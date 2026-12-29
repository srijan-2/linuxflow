// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling with real GTK windows, a virtual mouse and keyboard: targets (G1), shortcuts (G2), side by side (G3).
// run: SIZE=1920x1080
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, film, log, pointer, press, shot, sleep, until} from '../harness/lib.js';
import {Apps, carry, drop, focus, rect, setup, stack, tap} from './tiling/client.js';

export async function run() {
    const {ext, settings, tiling} = await setup({gap: 0, 'side-by-side': false});
    const app = await new Apps('Tiles').start();
    const a = await app.open('A');
    const {monitors, primaryIndex} = Main.layoutManager;
    const m = monitors[primaryIndex];
    const area = Main.layoutManager.getWorkAreaForMonitor(primaryIndex);
    const [W, H] = [area.width, area.height];
    const box = (x, y, w, h) => `${area.x + x},${area.y + y} ${w}x${h}`;
    const PLACES = {
        left: box(0, 0, W / 2, H), right: box(W / 2, 0, W / 2, H), top: box(0, 0, W, H / 2), bottom: box(0, H / 2, W, H / 2),
        'top-left': box(0, 0, W / 2, H / 2), 'top-right': box(W / 2, 0, W / 2, H / 2),
        'bottom-left': box(0, H / 2, W / 2, H / 2), 'bottom-right': box(W / 2, H / 2, W / 2, H / 2),
    };
    const start = rect(a);
    const preview = () => tiling()._drag?._preview;

    // --- shortcuts
    await focus(a);
    for (const [name, key] of [['left', 'Left'], ['right', 'Right'], ...Object.keys(PLACES).slice(2).map(n => [n, `tile-${n}`])]) {
        await tap(key);
        check(`shortcut: ${name}`, rect(a) === PLACES[name], rect(a));
    }
    await tap('Down');
    check('Super+Down brings size and place back', rect(a) === start, `${rect(a)} was ${start}`);
    await tap('tile-top-left');
    await tap('tile-top-left');
    check('so does the same shortcut again', rect(a) === start, rect(a));
    await tap('Up');
    check('Super+Up still maximises', a.get_maximized() === 3);
    await tap('Left');
    check('a maximised window tiles', rect(a) === PLACES.left && !a.get_maximized(), `${rect(a)} ${a.get_maximized()}`);
    await tap('Down');
    check('and goes back to what it was before that', rect(a) === start, rect(a));
    await tap('Right');
    await tap('Up');
    await tap('Down');
    check('un-maximised, it is a tile again', rect(a) === PLACES.right, rect(a));
    await tap('Down');
    check('then free again', rect(a) === start, rect(a));
    await tap('Left');
    await tap('center-window');
    check('centred at its own size', rect(a) === box((W - 600) / 2, (H - 400) / 2, 600, 400), rect(a));

    // --- targets
    const middle = [m.x + W / 2, m.y + m.height / 2];
    for (const [name, x, y] of [['left', 0, middle[1]], ['top-left', 0, 40], ['bottom-left', 3, m.height - 1],
        ['right', m.width - 1, middle[1]], ['top-right', m.width - 1, 2], ['bottom-right', m.width - 1, m.height - 60], ['bottom', middle[0], m.height - 1]]) {
        const before = rect(a);
        await carry(a, m.x + x, m.y + y);
        await until(() => !preview().get_transition('width') && !preview().get_transition('x'), 2000);
        const seen = `${preview().x},${preview().y} ${preview().width}x${preview().height}`;
        check(`dragging shows ${name}`, preview().visible && seen === PLACES[name], seen);
        await drop();
        check(`and drops there`, rect(a) === PLACES[name], rect(a));
        check('the preview goes', await until(() => !preview().visible, 1000));
        await tap('Down');
        check('and it comes back', rect(a) === before, `${rect(a)} was ${before}`);
    }
    await carry(a, middle[0], m.y);
    await shot('tiling-target-maximise');
    await drop();
    check('the top maximises', a.get_maximized() === 3);
    await tap('Down');
    await carry(a, ...middle);
    check('no target in the middle', !preview()?.visible || !tiling()._drag._target);
    await pointer.move(m.x, middle[1], 6);
    check('one at the edge', tiling()._drag._target?.name === 'left');
    await pointer.move(...middle, 6);
    check('and none after leaving it again', !tiling()._drag._target && await until(() => !preview().visible, 1000));
    await pointer.move(m.x, middle[1], 6);
    await sleep(150);
    await press(Clutter.KEY_Escape);
    await sleep(500);
    check('Esc cancels: no tile', !tiling()._tiles.get(a) && a.get_frame_rect().width === 600, rect(a));
    await pointer.button(false);
    await sleep(300);

    // dragged out of a tile, by its right end so the smaller window has to come to the pointer
    await tap('Left');
    await carry(a, 1000, 600, {grip: 700});
    let r = a.get_frame_rect();
    let [x, y] = global.get_pointer();
    check('dragged away it is small again, under the pointer', r.width === 600 && r.height === 400 && x > r.x && x < r.x + 600 && y >= r.y && y < r.y + 40,
        `${rect(a)} pointer ${x},${y}`);
    await pointer.move(1100, 650, 5);
    await sleep(100);
    check('and follows it', a.get_frame_rect().x === r.x + 100 && a.get_frame_rect().y === r.y + 50, rect(a));
    await drop();
    check('and stays where it is let go', a.get_frame_rect().x === r.x + 100 && !tiling()._tiles.get(a), rect(a));
    await tap('Left');
    await carry(a, 810, 60, {grip: 800});
    await drop();
    check('a nudge does not take it out', rect(a) === PLACES.left, rect(a));
    await carry(a, 1000, 600);
    await press(Clutter.KEY_Escape);
    await sleep(700);
    await pointer.button(false);
    check('Esc puts a tile back', rect(a) === PLACES.left && tiling()._tiles.isShown(a), rect(a));
    await sleep(300);
    await carry(a, m.x + m.width - 1, 600);
    await drop();
    check('from tile to tile', rect(a) === PLACES.right, rect(a));
    await tap('Down');
    check('the first size is not forgotten on the way', a.get_frame_rect().width === 600 && a.get_frame_rect().height === 400, rect(a));

    // --- side by side
    settings.set_boolean('side-by-side', true);
    settings.set_int('gap', 8);
    const [b, c] = [await app.open('B', '700x500'), await app.open('C', '500x600')];
    await focus(a);
    const chooser = () => tiling()._chooser;
    await tap('Left');
    check('the others are offered', chooser().open && chooser()._cards.length === 2, chooser()._cards?.length);
    await sleep(500);
    await shot('tiling-chooser');
    await press(Clutter.KEY_Escape);
    await sleep(300);
    check('Esc leaves it empty', !chooser().open && Main.modalCount === 0 && !tiling()._tiles.get(b));
    await tap('Right');
    await pointer.click(1400, 500);
    await sleep(300);
    check('so does a click elsewhere', !chooser().open && Main.modalCount === 0);
    await tap('Left');
    await press(Clutter.KEY_Right);
    await press(Clutter.KEY_Return);
    await sleep(900);
    const [second] = [b, c].filter(w => tiling()._tiles.get(w));
    check('picked by keyboard', second && rect(second) === '964,40 948x1032', second && rect(second));
    check('it has the focus', global.display.focus_window === second);
    check('nothing left to fill, nothing asked', !chooser().open && Main.modalCount === 0);
    check('they are a group', tiling()._tiles.group(a)?.size === 2);
    await shot('tiling-halves');
    await focus(a);
    await tap('tile-top-left');
    check('beside a half, the last quarter is offered', chooser().open);
    await sleep(300);
    await shot('tiling-chooser-quarter');
    const card = chooser()._cards[0];
    await pointer.click(...pointer.center(card));
    await sleep(900);
    const third = [b, c].find(w => w !== second);
    check('picked by mouse', rect(third) === '8,560 948x512', rect(third));
    check('three in the group', tiling()._tiles.group(a)?.size === 3, tiling()._tiles.group(a)?.size);
    await shot('tiling-three');
    await tap('tile-top-left');
    check('shortcuts work while it asks', chooser().open);
    await tap('tile-bottom-left');
    check('and move the same window', rect(third) === '8,560 948x512', rect(third));
    await press(Clutter.KEY_Escape);
    log('stack', stack(), rect(a), rect(b), rect(c));
    await film('tiling-chooser', async () => {
        await focus(a);
        await tap('Left');
    }, {slow: 40, ms: 100});
    await press(Clutter.KEY_Escape);
    void Gio;
    void ext;
}
