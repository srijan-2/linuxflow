// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling: windows that do not play along, and everything every module has to survive.
// run: SIZE=1920x1080
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, film, log, pointer, press, shot, sleep, SPACES, toggle, until} from '../harness/lib.js';
import {Apps, carry, drop, focus, rect, setup, stack, tap} from './tiling/client.js';

export async function run() {
    const {ext, settings, tiling} = await setup({'side-by-side': false});
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    const app = await new Apps('Tiles').start();
    const tiles = () => tiling()._tiles;
    const right = w => w.get_frame_rect().x + w.get_frame_rect().width;

    // --- smallest sizes
    const wide = await app.open('Wide', '1200x600', 'min=1100x400');
    await focus(wide);
    await tap('Left');
    await sleep(900);
    check('too wide for half: it gets the room it needs', wide.get_frame_rect().x === 8 && right(wide) >= 1108 && tiles().get(wide).edges[2] > 0.5, rect(wide));
    const a = await app.open('A');
    await focus(a);
    settings.set_boolean('side-by-side', true);
    await focus(wide);
    await tap('Left');
    await tap('Left');
    await sleep(1200);
    await press(Clutter.KEY_Return);
    await sleep(1200);
    check('and the other gets the rest', a.get_frame_rect().x - right(wide) === 8 && right(a) === 1912, `${rect(wide)} ${rect(a)}`);
    settings.set_boolean('side-by-side', false);
    await tap('Down');
    await focus(wide);
    await tap('Right');
    await sleep(900);
    check('on the right it grows to the left', right(wide) === 1912 && wide.get_frame_rect().width >= 1100, rect(wide));
    const wide2 = await app.open('Wide2', '1200x600', 'min=1000x400');
    await focus(wide2);
    await tap('Left');
    await sleep(1500);
    check('two that do not fit both stay on the screen', wide2.get_frame_rect().x >= 0 && right(wide) <= 1920 && right(wide2) <= 1920, `${rect(wide)} ${rect(wide2)}`);
    app.tell('close', 'Wide2');
    app.tell('close', 'Wide');
    await sleep(500);

    // the divider stops where the neighbour cannot get smaller
    const [b, stiff] = [await app.open('B'), await app.open('Stiff', '700x500', 'min=600x300')];
    await focus(b);
    await tap('Left');
    await focus(stiff);
    await tap('Right');
    await pointer.move(900, 500);
    await pointer.move(960, 500);
    await sleep(200);
    await pointer.button(true);
    await pointer.move(1700, 500, 20);
    await sleep(300);
    check('while dragging, the neighbour stays on the screen', right(stiff) <= 1920, `${rect(b)} ${rect(stiff)}`);
    await drop();
    await sleep(900);
    check('and the edge goes back to where it fits', stiff.get_frame_rect().x - right(b) === 8 && right(stiff) === 1912 && stiff.get_frame_rect().width >= 600 &&
        stiff.get_frame_rect().width < 640, `${rect(b)} ${rect(stiff)}`);
    app.tell('size', 'Stiff', '900x300'); // an app that wants more later
    await sleep(2500);
    check('an app that grows later pushes its neighbour', stiff.get_frame_rect().x - right(b) === 8 && right(stiff) === 1912 && stiff.get_frame_rect().width >= 900, `${rect(b)} ${rect(stiff)}`);
    b.move_frame(true, 300, 300);
    await sleep(900);
    check('moved by somebody else: not a tile any more', !tiles().get(b) && !tiles().group(stiff));
    app.tell('close', 'Stiff');
    b.move_resize_frame(true, 300, 300, 600, 400);
    await sleep(500);

    // --- windows that cannot be tiled
    const fixed = await app.open('Fixed', '500x300', 'fixed');
    await focus(fixed);
    let before = rect(fixed);
    await tap('Left');
    check('a fixed size stays', rect(fixed) === before && !tiles().get(fixed), rect(fixed));
    await carry(fixed, 0, 500);
    check('and gets no target', !tiling()._drag._target);
    await drop();
    app.tell('dialog', 'Dialog', 'A');
    const dialog = await app.shown('Dialog');
    await focus(dialog);
    before = rect(dialog);
    await tap('Left');
    check('a dialog is left alone', rect(dialog) === before && !tiles().get(dialog), rect(dialog));
    app.tell('close', 'Dialog');
    await sleep(300);
    await focus(a);
    app.tell('fullscreen', 'A');
    await sleep(700);
    before = rect(a);
    await tap('Left');
    check('so is a fullscreen one', rect(a) === before && a.is_fullscreen(), rect(a));
    app.tell('unfullscreen', 'A');
    await sleep(700);
    await tap('Left');
    app.tell('fullscreen', 'A');
    await sleep(700);
    check('fullscreen out of a tile', a.is_fullscreen() && rect(a) === '0,0 1920x1080', rect(a));
    app.tell('unfullscreen', 'A');
    await sleep(900);
    check('and back into it', rect(a) === '8,40 948x1032' && tiles().isShown(a), rect(a));
    b.stick();
    await focus(b);
    await tap('Right');
    check('a pinned window tiles, but is in no group with others', rect(b).startsWith('964,40') && !tiles().group(b), rect(b));
    b.unstick();
    await focus(b);
    await tap('Right');
    await tap('Right');
    check('unpinned it joins', tiles().group(b)?.size === 2);

    // --- the screen lock stops and starts the extension
    const kept = () => `${rect(a)} ${rect(b)} ${tiles().get(a)?.edges} ${tiles().get(b)?.edges} ${tiles().group(a)?.size}`;
    before = kept();
    const lock = async () => {
        ext.disable();
        const free = mutter.get_user_value('edge-tiling') === null;
        await sleep(200);
        await ext.enable();
        await sleep(700);
        return free;
    };
    check('GNOME has its edge tiling back meanwhile', await lock());
    check('locking keeps tiles and groups', kept() === before, `${kept()} was ${before}`);
    await focus(b);
    await tap('Down');
    check('and the size from before', b.get_frame_rect().width === 600, rect(b));
    await tap('Right');

    // --- off in the middle
    const main = ext._settings;
    const off = async () => {
        main.set_boolean('module-tiling', false);
        await sleep(300);
    };
    const on = async () => {
        main.set_boolean('module-tiling', true);
        await sleep(400);
    };
    const whole = w => {
        const actor = w.get_compositor_private();
        return actor.scale_x === 1 && actor.scale_y === 1 && actor.translation_x === 0 && actor.translation_y === 0;
    };
    const st = St.Settings.get();
    st.slow_down_factor = 60;
    await focus(b);
    await press(Clutter.KEY_Super_L, Clutter.KEY_Left);
    await sleep(150);
    check('a window is half way', !whole(b));
    await off();
    st.slow_down_factor = 1;
    check('turned off then: it is whole', whole(b));
    await on();
    await carry(b, 0, 500);
    await off();
    check('off while dragging: no preview left, the drag goes on', global.display.is_grabbed() &&
        !global.window_group.get_children().some(c => c.get_first_child?.()?.has_style_class_name?.('sp-surface')));
    await pointer.move(300, 500, 3);
    await pointer.move(0, 500, 3); // GNOME looks when the pointer moves
    await sleep(300);
    await drop();
    check('and GNOME tiles again', b.get_maximized() === 2, `${b.get_maximized()} ${rect(b)}`);
    b.unmaximize(3);
    await sleep(500);
    await on();
    await focus(b);
    await tap('Right');
    await focus(a);
    await tap('Left');
    await pointer.move(900, 500);
    await pointer.move(960, 500);
    await sleep(150);
    await pointer.button(true);
    await pointer.move(1100, 500, 5);
    await off();
    await pointer.button(false);
    check('off while resizing', !global.display.is_grabbed() && await until(() => !global.display.is_grabbed()));
    await on();
    settings.set_boolean('side-by-side', true);
    await focus(a);
    await tap('tile-top-left');
    check('the chooser is open', tiling()._chooser.open);
    await off();
    check('off then: the keyboard is free', Main.modalCount === 0 && Main.actionMode === 1, `${Main.modalCount} ${Main.actionMode}`);
    await on();
    settings.set_boolean('side-by-side', false);

    // --- 20 times
    await focus(a);
    await tap('Left');
    await focus(b);
    await tap('Right');
    await off();
    const count = () => [Main.uiGroup.get_n_children(), Main.layoutManager.uiGroup.get_n_children(), global.window_group.get_n_children(), Main.modalCount,
        Object.keys(Main.wm._allowedKeybindings).filter(k => k.startsWith('tile-') || k === 'switch-here').length].join();
    const left = count();
    for (let i = 0; i < 20; i++) {
        main.set_boolean('module-tiling', true);
        main.set_boolean('module-tiling', false);
    }
    await sleep(500);
    check('20 times on and off leaves nothing', count() === left && mutter.get_user_value('edge-tiling') === null, `${left} -> ${count()}`);
    await focus(b);
    await press(Clutter.KEY_Super_L, Clutter.KEY_Left);
    await sleep(500);
    check('GNOME has its shortcuts back', b.get_maximized() === 2, b.get_maximized());
    b.unmaximize(3);

    // --- settings that make no sense
    const raw = (key, text) => GLib.spawn_command_line_sync(`dconf write /org/gnome/shell/extensions/spaces/tiling/${key} "${text}"`);
    raw('gap', '999');
    raw('edge-tiling-before', "'rubbish'");
    raw('paused-extensions', "{'x': true, '../../etc': false}");
    raw('tile-top', "['nonsense', '<Bad>']");
    await sleep(300);
    await on();
    check('nonsense in the settings: it runs', !!tiling() && !ext._modules.errors.size, JSON.stringify([...ext._modules.errors]));
    check('with a gap that makes sense', tiles().gap <= 24, tiles().gap);
    settings.reset('gap');
    settings.reset('paused-extensions');
    settings.reset('tile-top');

    // --- appearance
    const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
    await focus(b);
    await tap('Down');
    b.move_resize_frame(true, 700, 400, 600, 400);
    await sleep(500);
    await carry(b, 600, 500);
    await film('tiling-drag', async () => {
        await pointer.move(0, 500, 3);
        await sleep(400);
        await pointer.move(0, 60, 3);
    }, {slow: 60, ms: 60});
    await sleep(300);
    await shot('tiling-target-dark');
    await drop();
    await tap('Down');
    await film('tiling-tile', async () => tap('Right'), {slow: 60, ms: 30});
    await film('tiling-untile', async () => tap('Down'), {slow: 60, ms: 30});
    desktop.set_string('color-scheme', 'prefer-light');
    await sleep(500);
    await carry(b, 1919, 500);
    await sleep(400);
    await shot('tiling-target-light');
    await drop();
    settings.set_boolean('side-by-side', true);
    await tap('Left');
    await sleep(300);
    await shot('tiling-chooser-light');
    await press(Clutter.KEY_Escape);
    a11y.set_boolean('high-contrast', true);
    desktop.set_double('text-scaling-factor', 1.5);
    await sleep(600);
    await tap('Right');
    await sleep(300);
    await shot('tiling-chooser-contrast');
    await press(Clutter.KEY_Escape);
    a11y.reset('high-contrast');
    desktop.reset('text-scaling-factor');
    desktop.reset('color-scheme');
    settings.set_boolean('side-by-side', false);
    desktop.set_boolean('enable-animations', false);
    await sleep(400);
    await focus(b);
    await press(Clutter.KEY_Super_L, Clutter.KEY_Left);
    await sleep(200);
    check('without animations it is there at once', rect(b).startsWith('8,40') && whole(b), rect(b));
    await carry(b, 1919, 500);
    check('and the preview too', tiling()._drag._preview.opacity === 255 && tiling()._drag._preview.x === 964, tiling()._drag._preview.x);
    await drop();
    desktop.reset('enable-animations');
    log(stack());
    await toggle(SPACES, false);
    check('GNOME is as it was', mutter.get_user_value('edge-tiling') === null);
}
