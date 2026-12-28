// Depth: pictures to look at, time per frame and memory with ten wallpapers. Few checks; read tests/out/depth-*.png.
// With the real model: link tests/out/depth-tools to a ~/.local/share/spaces/depth made by helper/setup.sh.
// expect: no depth for a wallpaper
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, film, log, mock, OUT, pointer, press, shot, sleep, spaces, toggle, until} from '../harness/lib.js';

const SHARED = '/usr/share/backgrounds';
const TOOLS = `${GLib.get_user_data_dir()}/spaces/depth`;
const TEN = ['Fuji_san_by_amaral.png', 'Little_numbat_boy_by_azskalt.png', 'Province_of_the_south_of_france_by_orbitelambda.jpg',
    'Monument_valley_by_orbitelambda.jpg', 'Rainbow_lightbulb_by_Daniel_Micallef.png', 'Clouds_by_Tibor_Mokanszki.jpg',
    'ubuntu-wallpaper-d.png', 'Fuwafuwa_nanbatto_san_by_amaral-light.png', 'Numbat_wallpaper_light_3480x2160.png',
    'warty-final-ubuntu.png'].map(f => `file://${SHARED}/${f}`);

// this process, in MB: ordinary memory, and what the graphics driver holds for it (it counts each open device once)
function memory() {
    const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);
    const rss = Number(read('/proc/self/status').match(/RssAnon:\s+(\d+)/)[1]) / 1024;
    const gpu = new Map();
    for (const info of Gio.File.new_for_path('/proc/self/fdinfo').enumerate_children('standard::name', 0, null)) {
        try {
            const text = read(`/proc/self/fdinfo/${info.get_name()}`);
            const total = [...text.matchAll(/drm-total-\w+:\s+(\d+)(?: (KiB|MiB))?/g)]
                .reduce((sum, [, n, unit]) => sum + n / (unit === 'MiB' ? 1 : unit === 'KiB' ? 1024 : 2 ** 20), 0);
            if (total)
                gpu.set(text.match(/drm-client-id:\s+(\d+)/)?.[1], total);
        } catch {
            // closed meanwhile
        }
    }
    return `${Math.round(rss)} MB + ${Math.round([...gpu.values()].reduce((a, b) => a + b, 0))} MB graphics`;
}

export async function run({openWindow, windows}) {
    Main.overview.hide();
    const gnome = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    iface.set_string('color-scheme', 'prefer-dark');
    ['picture-uri', 'picture-uri-dark'].forEach(k => gnome.set_string(k, TEN[0]));
    mock('/org/freedesktop/UPower', 'org.freedesktop.UPower', 'OnBattery', new GLib.Variant('b', false));
    const real = GLib.file_test(`${OUT}/depth-tools/model.onnx`, GLib.FileTest.EXISTS);
    if (real) {
        GLib.mkdir_with_parents(GLib.path_get_dirname(TOOLS), 0o700);
        Gio.File.new_for_path(TOOLS).make_symbolic_link(GLib.file_read_link(`${OUT}/depth-tools`), null);
    } else {
        log('no model in tests/out/depth-tools: pictures stay flat');
    }
    await toggle('ding@rastersoft.com'); // Ubuntu's desktop icons
    GLib.mkdir_with_parents(`${GLib.get_home_dir()}/Desktop/A folder`, 0o700);
    await sleep(2500);

    const manager = global.workspace_manager;
    const go = async i => {
        manager.get_workspace_by_index(i).activate(global.get_current_time());
        await until(() => !Main.wm._workspaceAnimation._switchData, 3000);
    };
    const ext = await spaces();
    const ws = ext._workspaces;
    while (ws.count < 10)
        ws.create();
    await go(0);
    const measure = async label => {
        const line = async (what, action) => {
            // not frameTimes(): its gaps also hold the time in which nothing moved
            let begin = 0;
            const costs = [];
            const stage = [global.stage.connect('before-update', () => (begin = GLib.get_monotonic_time())),
                global.stage.connect('after-update', () => costs.push((GLib.get_monotonic_time() - begin) / 1000))];
            await action();
            stage.forEach(id => global.stage.disconnect(id));
            costs.sort((a, b) => a - b);
            const share = q => costs[Math.min(costs.length - 1, Math.floor(q * costs.length))];
            log(`${label}, ${what}: ${costs.length} frames, ${[0.5, 0.95, 1].map(q => share(q).toFixed(1)).join(' / ')} ms (median, 95 %, longest)`);
            return share(0.95);
        };
        const all = [];
        all.push(await line('pointer', async () => {
            await pointer.move(100, 300, 30);
            await pointer.move(1800, 800, 60);
        }));
        all.push(await line('switch', async () => {
            await go(1);
            await go(0);
        }));
        all.push(await line('overview', async () => {
            Main.overview.show();
            await sleep(700);
            Main.overview.hide();
            await sleep(700);
        }));
        return Math.max(...all);
    };
    await measure('without Depth');
    log('memory without Depth:', memory());

    ext._settings.set_boolean('module-depth', true);
    let depth = ext._modules.get('depth');
    const settings = depth._settings;
    const pictures = () => [...depth._pictures._all.values()];
    const settled = () => until(() => pictures().every(p => p.state !== 'loading' && (!real || p.depth)) && !depth._idle, 200000);
    TEN.slice(1).forEach((uri, i) => depth.setWallpaper(ws.id(i + 1), uri));
    await sleep(100);
    check('all ten are ready', await settled());
    await sleep(1000);
    log('memory with ten wallpapers, three loaded:', memory());
    const cost = await measure('with Depth');
    check('95 % of all frames take less than 8 ms', cost < 8, cost);
    for (let i = 0; i < 10; i++) {
        await go(i);
        await sleep(400);
    }
    await go(1);
    await sleep(1000);
    log('memory after visiting all ten:', memory());
    Main.overview.showApps();
    await sleep(1500);
    await shot('depth-apps');
    log('memory with all ten in sight:', memory());
    Main.overview.hide();
    await sleep(1500);
    log('memory after that:', memory());

    settings.set_int('amplitude', 24);
    for (const [i, name] of [[0, 'fuji'], [1, 'numbat'], [2, 'tree']]) {
        await go(i);
        for (const [x, side] of [[10, 'left'], [1910, 'right']]) {
            await pointer.move(x, 20, 3);
            await until(() => !depth._camera.moving, 3000);
            await sleep(300);
            await shot(`depth-${name}-${side}`);
        }
    }
    settings.reset('amplitude');
    await toggle('ding@rastersoft.com', false); // GNOME restarts every extension after it, Spaces too
    await until(() => ext._modules?.get('depth'));
    depth = ext._modules.get('depth');
    await settled();
    await sleep(1000);
    settings.set_boolean('drift', true);
    await go(1);
    await film('depth-drift', () => {}, {slow: 1, ms: 8000});
    settings.set_boolean('drift', false);

    openWindow('A window');
    await until(() => windows().some(w => w.title === 'A window'));
    await sleep(700);
    // stopped half way, one after the other: a film misses most of it because timelines run fast here
    press(Clutter.KEY_Super_L, Clutter.KEY_Page_Down);
    await until(() => Main.wm._workspaceAnimation._switchData?.monitors[0].get_transition('progress'), 1000);
    const [slide] = Main.wm._workspaceAnimation._switchData.monitors;
    const transition = slide.get_transition('progress');
    transition.pause();
    const start = slide.progress;
    for (const part of [0, 35, 70, 100]) {
        slide.progress = Math.round(start) + part / 100;
        await sleep(200);
        await shot(`depth-switch-${part}`);
    }
    transition.start();
    await until(() => !Main.wm._workspaceAnimation._switchData, 5000);
    await shot('depth-switch-done');
    await go(1);
    await film('depth-overview', () => Main.overview.show(), {slow: 100, ms: 300});
    await shot('depth-cards');
    Main.overview.hide();
    await sleep(700);

    settings.set_string('light', 'grade');
    await until(() => pictures().every(p => p.light), 60000);
    for (const [hour, phase] of [[7, 'dawn'], [12, 'day'], [19, 'dusk'], [23, 'night']]) {
        depth._now = () => GLib.DateTime.new_local(2026, 6, 1, hour, 0, 0);
        depth._syncLight();
        await sleep(1500);
        await shot(`depth-light-${phase}`);
    }
    Main.overview.show();
    await sleep(1200);
    await shot('depth-cards-night');
    Main.overview.hide();
    await sleep(500);

    Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
        Gio.SubprocessFlags.NONE).wait(null);
    settings.set_string('light', 'pictures');
    settings.set_value('light-pictures', new GLib.Variant('a{ss}', {day: TEN[5], night: 'file:///gone/night.jpg'}));
    Main.extensionManager.openExtensionPrefs(ext.uuid, '', {});
    const prefs = () => windows().find(w => w.wm_class?.includes('Extensions') || w.title === 'Spaces');
    if (!await until(prefs, 30000)) {
        check('preferences open', false, windows().map(w => `${w.title} ${w.wm_class}`));
        return;
    }
    await sleep(2500);
    prefs().move_resize_frame(true, 560, 40, 800, 1000);
    Main.activateWindow(prefs());
    await sleep(800);
    const {x, y, width} = prefs().get_frame_rect();
    await pointer.click(x + width / 2 + 60, y + 25); // the second tab
    await sleep(1000);
    await shot('depth-prefs-modules');
    for (const name of ['depth-prefs', 'depth-prefs-end']) {
        // the button of the module's row, then to the end of its page
        if (name === 'depth-prefs')
            await pointer.click(x + width - 145, y + 175);
        else
            await press(Clutter.KEY_End);
        await sleep(2500);
        await shot(name);
    }
}
