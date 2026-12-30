// What the glass costs on this machine's GPU: render engine time (i915 fdinfo), frame cost and memory, for no glass,
// frosted and optical, with three surfaces open and something moving behind them, and at rest.
// Run alone. Budgets are for the i7-1065G7 (Iris Plus G7) at 1080p.
// run: MODULES=glass KILL=300
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import System from 'system';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, frameTimes, log, sleep, spaces} from '../harness/lib.js';

const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);

// {driver, ns of the render engine, KiB of GPU memory} of this process; a DRM client can have several descriptors
function gpu() {
    const clients = new Map();
    const dir = Gio.File.new_for_path('/proc/self/fdinfo').enumerate_children('standard::name', 0, null);
    for (let info; (info = dir.next_file(null));) {
        let text;
        try {
            text = read(`/proc/self/fdinfo/${info.get_name()}`);
        } catch {
            continue; // closed meanwhile
        }
        const id = /drm-client-id:\s*(\d+)/.exec(text)?.[1];
        if (!id)
            continue;
        clients.set(id, {
            driver: /drm-driver:\s*(\S+)/.exec(text)?.[1],
            ns: Number(/drm-engine-render:\s*(\d+)/.exec(text)?.[1] ?? 0),
            // the kernel writes whichever unit is exact
            kib: [...text.matchAll(/drm-resident-[^:]+:\s*(\d+)( [KM]iB)?/g)]
                .reduce((sum, [, n, unit]) => sum + n * (unit === ' MiB' ? 1024 : unit === ' KiB' ? 1 : 1 / 1024), 0),
        });
    }
    const all = [...clients.values()];
    return {driver: all.map(c => c.driver).join(), ns: all.reduce((s, c) => s + c.ns, 0), kib: all.reduce((s, c) => s + c.kib, 0)};
}

const rss = async () => {
    for (let i = 0; i < 3; i++) {
        System.gc();
        await sleep(300);
    }
    return Number(/VmRSS:\s+(\d+)/.exec(read('/proc/self/status'))[1]) / 1024;
};

export async function run() {
    const ext = await spaces('glass');
    Main.overview.hide();
    await sleep(2000);
    const theme = ext._theme;
    log(`note: GPU driver ${gpu().driver || 'not reported'}`);

    const bare = await rss(), bareGpu = gpu().kib;
    const actors = [['sp-surface-low', 260, 90], ['sp-surface', 640, 420], ['sp-surface-raised', 620, 480]].map(([cls, width, height], i) => {
        const box = new St.Widget({style_class: cls, width, height, x: 40 + i * 660, y: 300});
        Main.uiGroup.add_child(box);
        theme.backdrop(box);
        return box;
    });
    const wave = new St.Widget({style: 'background-color: rgba(255,255,255,0.4);', width: 220, height: 1080});
    global.window_group.add_child(wave);

    const measure = async name => {
        await sleep(1200);
        const before = gpu().ns;
        let frames = 0;
        const counter = global.stage.connect('after-paint', () => frames++);
        const times = await frameTimes(async () => {
            for (let i = 0; i < 12; i++) {
                wave.ease({x: i % 2 ? 0 : 1700, duration: 700});
                await sleep(720);
            }
        });
        global.stage.disconnect(counter);
        const perFrame = (gpu().ns - before) / 1e6 / frames;
        await sleep(1500);
        const still = gpu().ns;
        await sleep(5000);
        const idle = (gpu().ns - still) / 1e6 / 5;
        const memory = await rss(), video = gpu().kib;
        log(`note: ${name}: GPU ${perFrame.toFixed(2)} ms/frame, frame median ${times.median.toFixed(2)} ms, 95% ${times.p95.toFixed(2)}, ` +
            `max ${times.max.toFixed(1)}; at rest GPU ${idle.toFixed(2)} ms/s; RSS +${(memory - bare).toFixed(1)} MB, GPU memory +${((video - bareGpu) / 1024).toFixed(1)} MB`);
        return {perFrame, idle, times};
    };

    theme.blur = false;
    await measure('no backdrop');
    theme.blur = true;
    theme.material = {...theme.tokens.material, optical: false};
    await measure('frosted');
    theme.material = {...theme.tokens.material, optical: true};
    const optical = await measure('optical');
    check('optical glass keeps the GPU under half a 60 Hz frame', optical.perFrame < 8, optical.perFrame);
    check('glass at rest costs the GPU next to nothing', optical.idle < 5, optical.idle);

    // on and off many times: nothing stays
    const start = await rss();
    for (let i = 0; i < 40; i++) {
        theme.material = {...theme.tokens.material, optical: i % 2 === 0};
        await sleep(100);
    }
    const grown = await rss() - start;
    check('40 changes of material leave no memory behind', grown < 25, `${grown.toFixed(1)} MB`);
    wave.destroy();
    actors.forEach(a => a.destroy());
}
