// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling: the shared edge (G4), groups (G5) and the switcher (G7), with real windows and virtual input.
// run: SIZE=1920x1080
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, film, frameTimes, log, pointer, press, shot, sleep, until} from '../harness/lib.js';
import {Apps, carry, drop, focus, rect, setup, stack, tap} from './tiling/client.js';

export async function run() {
    const {ext, settings, tiling} = await setup({'side-by-side': false});
    const app = await new Apps('Tiles').start();
    const [a, b, c, d] = [await app.open('A'), await app.open('B'), await app.open('C'), await app.open('D')];
    const tiles = () => tiling()._tiles;
    const members = w => [...tiles().group(w) ?? []].map(m => m.title).sort().join('');
    const put = async (w, key) => {
        await focus(w);
        await tap(key);
    };
    const gapOf = (left, right) => {
        const [l, r] = [left.get_frame_rect(), right.get_frame_rect()];
        return r.x - l.x - l.width;
    };

    // --- shared edge
    await put(a, 'Left');
    await put(b, 'Right');
    check('two halves are a group', members(a) === 'AB', members(a));
    check('with one handle between them', tiling()._edges._handles.size === 1);
    const grabEdge = async (x, y = 500) => {
        await pointer.move(x - 40, y, 2);
        await pointer.move(x, y);
        await sleep(200);
        await pointer.button(true);
    };
    await focus(a);
    const lume = () => [...tiling()._edges._handles.values()][0]._lume;
    await film('tiling-hover', async () => {
        await grabEdge(959); // inside the gap: the handle
        await sleep(300);
    }, {slow: 60, ms: 60});
    check('the lume shows where it can be taken, and stays', lume().opacity === 255, lume().opacity);
    await shot('tiling-divider');
    await pointer.move(1159, 500, 8);
    await sleep(300);
    check('the gap resizes both, while it is dragged', Math.abs(a.get_frame_rect().width - 1148) < 3 && gapOf(a, b) === 8,
        `${rect(a)} ${rect(b)}`);
    await drop();
    await pointer.move(1500, 500, 4);
    await until(() => lume().opacity === 0, 1500);
    check('and goes when the pointer does', lume().opacity === 0, lume().opacity);
    check('and after', gapOf(a, b) === 8 && b.get_frame_rect().x + b.get_frame_rect().width === 1912, `${rect(a)} ${rect(b)}`);
    await focus(b);
    const edge = b.get_frame_rect().x;
    settings.set_int('gap', 0); // now the windows' own borders
    await sleep(800);
    check('without a gap they touch', gapOf(a, b) === 0 && tiling()._edges._handles.size === 0, `${rect(a)} ${rect(b)}`);
    const own = b.get_frame_rect().x;
    await grabEdge(own - 3);
    await pointer.move(own - 303, 500, 8);
    await sleep(300);
    check('the border of a window does the same', gapOf(a, b) === 0 && Math.abs(b.get_frame_rect().x - own + 300) < 3, `${rect(a)} ${rect(b)} from ${edge}`);
    await drop();
    for (let i = 0; i < 20; i++) {
        const at = b.get_frame_rect().x;
        await grabEdge(at - 3, 300 + i * 10);
        await pointer.move(at - 3 + [173, -91, 37, -119][i % 4], 300 + i * 10, 4);
        await sleep(60);
        await pointer.button(false);
        await sleep(450);
    }
    await sleep(600);
    check('twenty times: no gap, no overlap, all of the screen', gapOf(a, b) === 0 && a.get_frame_rect().x === 0 &&
        b.get_frame_rect().x + b.get_frame_rect().width === 1920, `${rect(a)} ${rect(b)}`);

    await shot('tiling-no-gap');
    settings.set_int('gap', 8);
    await put(c, 'tile-bottom-right');
    await put(b, 'tile-top-right');
    check('quarters beside a resized half take what it leaves', gapOf(a, b) === 8 && gapOf(a, c) === 8, `${rect(a)} ${rect(b)} ${rect(c)}`);
    check('a half and two quarters: three in the group', members(a) === 'ABC', members(a));
    check('and two handles', tiling()._edges._handles.size === 2, tiling()._edges._handles.size);
    await focus(a);
    const line = a.get_frame_rect().x + a.get_frame_rect().width + 4;
    await grabEdge(line);
    await pointer.move(line + 150, 500, 8);
    const times = await frameTimes(async () => {
        await pointer.move(line - 100, 500, 40);
        await pointer.move(line + 150, 500, 40);
    });
    log(`resizing three windows in step: median ${times.median.toFixed(1)} ms, p95 ${times.p95.toFixed(1)} ms, max ${times.max.toFixed(1)} ms a frame, ${times.frames} frames`);
    await drop();
    check('one edge moves both quarters', gapOf(a, b) === 8 && gapOf(a, c) === 8, `${rect(a)} ${rect(b)} ${rect(c)}`);
    // the keyboard way: Alt+F8, then the arrow keys
    await focus(a);
    await press(Clutter.KEY_Alt_L, Clutter.KEY_F8);
    await sleep(200);
    for (let i = 0; i < 4; i++)
        await press(Clutter.KEY_Right);
    await press(Clutter.KEY_Return);
    await sleep(900);
    check('resizing by keyboard too', gapOf(a, b) === 8 && gapOf(a, c) === 8, `${rect(a)} ${rect(b)}`);

    // --- groups
    await focus(d);
    d.move_resize_frame(true, 300, 200, 1300, 700);
    await sleep(500);
    check('D covers them', stack().endsWith('D'), stack());
    const focused = [];
    const id = global.display.connect('notify::focus-window', () => focused.push(global.display.focus_window?.title));
    await film('tiling-raise', async () => a.activate(global.get_current_time()), {slow: 30, ms: 60});
    await sleep(300);
    global.display.disconnect(id);
    check('raising one raises all, itself on top', stack().startsWith('D') && stack().endsWith('A'), stack());
    check('the focus goes nowhere else', focused.join() === 'A', focused.join());
    a.minimize();
    await sleep(800);
    check('minimised together', b.minimized && c.minimized && !d.minimized);
    b.activate(global.get_current_time());
    await sleep(800);
    check('and back together, the right one with the focus', !a.minimized && !c.minimized && global.display.focus_window === b, global.display.focus_window?.title);
    check('all above D', stack().startsWith('D') && stack().endsWith('B'), stack());
    settings.set_boolean('groups', false);
    await focus(d);
    await focus(a);
    check('turned off: only one is raised', stack().endsWith('DA'), stack());
    c.minimize();
    await sleep(500);
    check('and minimised', !a.minimized && !b.minimized);
    c.unminimize();
    await sleep(500);
    settings.set_boolean('groups', true);
    await focus(a);
    check('on again', stack().startsWith('D'), stack());

    // ungroup by dragging away
    await carry(c, 900, 500);
    await drop();
    check('dragged away: out of the group', members(a) === 'AB' && !tiles().group(c), members(a));
    await carry(b, 900, 500);
    await drop();
    check('one left is no group', !tiles().group(a) && !tiles().group(b));

    // group by shortcut
    await tap('Down');
    await focus(c);
    await focus(d);
    await tap('group-window');
    check('grouped by shortcut with the one before', members(d) === 'CD', members(d));
    await shot('tiling-grouped');
    await focus(b);
    await focus(d);
    await focus(b);
    await tap('group-window');
    check('a third joins', members(b) === 'BCD', members(b));
    await focus(a);
    await focus(c);
    check('they come together', stack().startsWith('A') && stack().endsWith('C'), stack());

    // --- switcher
    const names = () => tiling()._switcher?._items.map(w => w.title).sort().join('');
    const keyboard = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const key = async (k, down) => {
        keyboard.notify_keyval(global.get_current_time() * 1000, k, down ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED);
        await sleep(60);
    };
    const hold = async on => {
        for (const k of [Clutter.KEY_Control_L, Clutter.KEY_Super_L])
            await key(k, on);
    };
    const stroke = async k => {
        await key(k, true);
        await key(k, false);
    };
    await hold(true);
    await stroke(Clutter.KEY_Tab);
    await sleep(500);
    check('inside a group: only the group', names() === 'BCD', names());
    await shot('tiling-switcher-group');
    const first = tiling()._switcher?._selectedIndex;
    await stroke(Clutter.KEY_Tab);
    check('again goes on', tiling()._switcher?._selectedIndex === (first + 1) % 3);
    await key(Clutter.KEY_Shift_L, true);
    await stroke(Clutter.KEY_Tab);
    await key(Clutter.KEY_Shift_L, false);
    check('Shift goes back', tiling()._switcher?._selectedIndex === first, tiling()._switcher?._selectedIndex);
    const chosen = tiling()._switcher?._items[first];
    await hold(false);
    await sleep(400);
    check('letting go picks', global.display.focus_window === chosen && !tiling()._switcher && Main.modalCount === 0, global.display.focus_window?.title);

    const second = global.workspace_manager.get_workspace_by_index(1) ?? global.workspace_manager.append_new_workspace(false, 0);
    await focus(b);
    await tap('group-window');
    b.change_workspace(second);
    await focus(a);
    await hold(true);
    await stroke(Clutter.KEY_Tab);
    await sleep(400);
    check('outside: this workspace only', names() === 'ACD', names());
    await shot('tiling-switcher');
    app.tell('close', 'C');
    await until(() => names() === 'AD', 2000);
    check('a window that closes leaves the list', names() === 'AD', names());
    ext._settings.set_boolean('module-tiling', false);
    await sleep(200);
    check('turned off while open: the keyboard is free', Main.modalCount === 0 && Main.actionMode === 1, `${Main.modalCount} ${Main.actionMode}`);
    await hold(false);
    ext._settings.set_boolean('module-tiling', true);
    await sleep(400);
    await hold(true);
    await stroke(Clutter.KEY_Tab);
    await sleep(200);
    await key(Clutter.KEY_Escape, true);
    await key(Clutter.KEY_Escape, false);
    await hold(false);
    await sleep(300);
    check('Esc closes it', !tiling()._switcher && Main.modalCount === 0);

    // a group ends with its windows
    await focus(a);
    await focus(d);
    await tap('group-window');
    check('grouped again', members(d) === 'AD', members(d));
    app.tell('close', 'A');
    await sleep(500);
    check('closed: no group left', !tiles().group(d) && tiles()._groups.size === 0);

    // --- in light
    new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_string('color-scheme', 'prefer-light');
    const e = await app.open('E');
    await put(d, 'Left');
    await put(e, 'Right');
    await pointer.move(900, 500);
    await pointer.move(960, 500);
    await sleep(400);
    await shot('tiling-divider-light');
    await film('tiling-switcher-light', async () => {
        await hold(true);
        await stroke(Clutter.KEY_Tab);
        await sleep(500);
        await stroke(Clutter.KEY_Tab);
        await sleep(300);
    }, {slow: 20, ms: 100});
    await shot('tiling-switcher-light');
    await hold(false);
}
