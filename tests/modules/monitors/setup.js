// SPDX-License-Identifier: GPL-2.0-or-later
// Shared by the tests of Monitors: windows on both monitors, and ways to say exactly what is on one of them.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, pointer, press, sleep, spaces, until} from '../../harness/lib.js';
import {at, Client, find, wm} from '../flow/client.js';

export const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
export const ONLY = 'workspaces-only-on-primary';
export const now = () => global.display.get_current_time_roundtrip(); // 0 would mean: ask for attention only
export const monitor = i => Main.layoutManager.monitors[i];
const {KEY_Control_L: CTRL, KEY_Alt_L: ALT, KEY_Shift_L: SHIFT} = Clutter;

// the windows drawn on a monitor, bottom to top, whatever Mutter thinks of them
export const visible = i => global.get_window_actors().filter(a => a.visible && a.meta_window.title &&
    a.meta_window.get_monitor() === i).map(a => a.meta_window);
export const titles = i => visible(i).map(w => w.title).join(' ');
export const picture = i => visible(i).map(w => {
    const {x, y, width, height} = w.get_frame_rect();
    return [w.title, x, y, width, height].join();
}).join(' ');
export const focus = () => global.display.focus_window?.title ?? 'none';

export async function over(i) {
    const {x, y, width, height} = monitor(i);
    await pointer.move(x + width / 2, y + height - 4);
}

export const next = () => press(CTRL, ALT, Clutter.KEY_Right);
export const previous = () => press(CTRL, ALT, Clutter.KEY_Left);
export const moveNext = () => press(CTRL, SHIFT, ALT, Clutter.KEY_Right);
export const movePrevious = () => press(CTRL, SHIFT, ALT, Clutter.KEY_Left);

// Fails if anything that is visible on monitor i is hidden, moved, restacked or covered by a slide in any frame of run()
export async function still(name, i, run) {
    const area = monitor(i);
    const before = picture(i);
    let frames = 0, bad = '';
    const id = global.stage.connect('before-paint', () => {
        frames++;
        const is = picture(i);
        const slides = Main.uiGroup.get_children().filter(a => a.constructor.name === 'MonitorGroup' && a.x === area.x && a.y === area.y);
        if (is !== before || slides.length)
            bad ||= `frame ${frames}: ${slides.length ? 'a slide over it' : is} instead of ${before}`;
    });
    await run();
    await sleep(600);
    global.stage.disconnect(id);
    check(`${name}: monitor ${i} stands still in all ${frames} frames`, frames > 0 && !bad, bad || 'no frame drawn');
}

// Spaces with only the named modules on, and workspaces One to Four
export async function setup(...modules) {
    const ext = await spaces('monitors', ...modules);
    while (wm.n_workspaces < 4)
        wm.append_new_workspace(false, now());
    ['One', 'Two', 'Three', 'Four'].forEach((name, i) => ext._workspaces.rename(at(i), name));
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await sleep(500);
    await pointer.click(960, 600); // the first press of a new virtual mouse never reaches a client
    return {ext, module: () => ext._modules.get('monitors'), settings: ext.getSettings('org.gnome.shell.extensions.spaces.monitors')};
}

// two windows on every monitor in view, one more on Two of every monitor
export async function furnish() {
    const client = await new Client('Office').start();
    for (const [i, {x, y}] of Main.layoutManager.monitors.entries()) {
        for (const [n, name] of ['a', 'b', 'two'].entries()) {
            const window = await client.open(`${i}${name}`, '460x320');
            window.move_frame(true, x + 60 + n * 160, y + 80 + n * 70);
        }
    }
    await sleep(500);
    for (let i = 0; i < Main.layoutManager.monitors.length; i++)
        find(`${i}two`).change_workspace(at(1));
    await sleep(500);
    return client;
}
