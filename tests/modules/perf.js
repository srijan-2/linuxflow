// What each module costs: idle CPU and repaints, frame cost, memory over many on/off cycles.
// run: KILL=500
// Numbers depend on the machine; run this alone. Budgets are for the i7-1065G7 at 1080p.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, frameTimes, log, sleep, SPACES, spaces, until} from '../harness/lib.js';

const IDLE = 10; // s
const CYCLES = 40;

const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);
const cpu = () => read('/proc/self/stat').split(') ')[1].split(' ').slice(11, 13).reduce((a, b) => a + Number(b), 0) * 10; // ms
const memory = async () => {
    for (let i = 0; i < 3; i++) {
        System.gc();
        await sleep(300);
    }
    return Number(/VmRSS:\s+(\d+)/.exec(read('/proc/self/status'))[1]) / 1024; // MB
};
const report = (name, value, unit, budget) =>
    check(`perf ${name}: ${value.toFixed(1)} ${unit} (budget ${budget})`, value <= budget, value);

export async function run({openWindow, windows}) {
    const ext = await spaces();
    const settings = ext._settings;
    const {MODULES} = await import(Main.extensionManager.lookup(SPACES).dir.get_child('modules/index.js').get_uri());
    const names = Object.keys(MODULES);
    ['a', 'b', 'c'].forEach(openWindow);
    await until(() => windows().length >= 3);
    const wm = global.workspace_manager;
    while (wm.n_workspaces < 4)
        wm.append_new_workspace(false, global.get_current_time());
    windows().slice(0, 2).forEach((w, i) => w.change_workspace_by_index(i, false));
    Main.overview.hide();
    await sleep(2000);

    const idle = async () => {
        let frames = 0;
        const id = global.stage.connect('after-paint', () => frames++);
        const before = cpu();
        await sleep(IDLE * 1000);
        global.stage.disconnect(id);
        return {ms: (cpu() - before) / IDLE, frames: frames / IDLE};
    };
    const on = async (...wanted) => {
        for (const name of names)
            settings.set_boolean(`module-${name}`, wanted.includes(name));
        await sleep(1500);
    };
    const moves = async label => {
        const overview = await frameTimes(async () => {
            Main.overview.show();
            await sleep(700);
            Main.overview.hide();
            await sleep(700);
        });
        report(`${label}: overview, median frame`, overview.median, 'ms', 8);
        const swipe = await frameTimes(async () => {
            for (const i of [1, 2, 1, 0]) {
                wm.get_workspace_by_index(i).activate(global.get_current_time());
                await sleep(400);
            }
        });
        report(`${label}: switch workspace, median frame`, swipe.median, 'ms', 8);
        log(`note: ${label}: 95th percentile overview ${overview.p95.toFixed(1)} ms, switch ${swipe.p95.toFixed(1)} ms`);
    };

    const base = await idle();
    log(`note: no modules: ${base.ms.toFixed(1)} ms CPU per s, ${base.frames.toFixed(1)} frames per s`);
    await moves('no modules');
    for (const name of names) {
        await on(name);
        const own = await idle();
        report(`${name}: extra idle CPU`, own.ms - base.ms, 'ms per s', 5);
        report(`${name}: idle repaints`, own.frames - base.frames, 'per s', 2);
    }
    await on(...names);
    const all = await idle();
    report('all modules: extra idle CPU', all.ms - base.ms, 'ms per s', 15);
    await moves('all modules');

    // the command palette: what one letter costs, matching and rows
    await on('command');
    const palette = ext._modules.get('command')._palette;
    palette.open();
    await sleep(500);
    const letters = [];
    for (const text of ['z', 'ze', 'q', 'qu', 'wi', 'win', 'set', 'sett', 'a', 'ap', 'e', 'en']) {
        const start = GLib.get_monotonic_time();
        palette._entry.text = text;
        letters.push((GLib.get_monotonic_time() - start) / 1000);
        await sleep(100);
    }
    palette.close();
    letters.sort((a, b) => a - b);
    report('command: one letter, median', letters[6], 'ms', 16);
    log(`note: command: slowest letter ${letters.at(-1).toFixed(1)} ms`);

    // the first cycles fill caches; growth after that is a leak
    const cycle = async n => {
        for (let i = 0; i < n; i++) {
            await on();
            for (const name of names)
                settings.set_boolean(`module-${name}`, true);
            await sleep(150);
        }
    };
    await cycle(10);
    const start = await memory();
    await cycle(CYCLES / 2);
    const middle = await memory();
    await cycle(CYCLES / 2);
    const end = await memory();
    log(`note: memory ${start.toFixed(0)} -> ${middle.toFixed(0)} -> ${end.toFixed(0)} MB`);
    report(`memory growth per on/off cycle`, Math.min((middle - start), (end - middle)) / (CYCLES / 2), 'MB', 0.2);
    Gio.Settings.sync();
}
