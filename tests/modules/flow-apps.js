// SPDX-License-Identifier: GPL-2.0-or-later
// Flow: all windows of the focused app, from every workspace (A13).
// run: SIZE=1920x1080
// run: SIZE=1280x720
// run: SIZE=1920x1080,1280x720
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, film, frameTimes, log, pointer, press, shot, sleep, type, until} from '../harness/lib.js';
import {active, at, Client, find, go, KEY, leftovers, setup, slowly} from './flow/client.js';

export async function run() {
    const {ext} = await setup();
    const overview = () => ext._modules.get('flow')._overview;
    const {monitors} = Main.layoutManager;
    const size = monitors.map(m => m.width).join('-');
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const open = async () => {
        await press(...KEY.overview);
        await sleep(500);
    };
    const closed = () => until(() => !overview()._actor, 3000);
    const titles = () => overview()._shown.map(t => t.window.title).join();
    const focused = () => overview()._shown.find(t => t.button.has_key_focus())?.window.title;
    const state = () => global.get_window_actors().map(a => {
        const r = a.meta_window.get_frame_rect();
        return `${a.meta_window.title} ${r.x},${r.y},${r.width}x${r.height} ${a.meta_window.get_workspace()?.index()} ${a.visible} ${a.opacity}`;
    }).join(' | ');

    await open();
    check('without a focused window it says so and nothing opens', !overview()._actor && !!ext._modules.get('flow')._toast._box);

    const one = await new Client('One').start(), other = await new Client('Other').start();
    await go(0);
    await other.open('elsewhere', '700x500');
    await one.open('Report', '800x500');
    await open();
    check('one window: it is shown', titles() === 'Report', titles());
    await shot(`flow-apps-1-${size}`);
    await press(Clutter.KEY_Escape);
    await closed();

    await go(1);
    await one.open('Letter', '500x600');
    await go(2);
    await one.open('Notes', '700x400');
    await go(0);
    const report = find('Report'), letter = find('Letter');
    report.activate(global.get_current_time());
    await sleep(400);
    const before = state();
    check('three windows, focus on the first', global.display.focus_window === report && active() === 0);

    await film(`flow-apps-open-${size}`, () => press(...KEY.overview), {slow: 200, ms: 35});
    check('only this app, from all workspaces', titles() === 'Report,Letter,Notes', titles());
    check('each says its workspace', overview()._tiles.map(t => t.button.accessible_name).join('|') ===
        'Report, Code|Letter, Web|Notes, Music', overview()._tiles.map(t => t.button.accessible_name).join('|'));
    check('the current window has the focus', focused() === 'Report', focused());
    check('live previews', overview()._tiles.every(t => t.preview.get_first_child()?.source === t.window.get_compositor_private()));
    await until(() => overview()._tiles.every(t => t.preview.scale_x === 1), 60000); // the film was in slow motion
    await shot(`flow-apps-3-${size}`);
    await film(`flow-apps-close-${size}`, () => press(Clutter.KEY_Escape), {slow: 200, ms: 35});
    await closed();
    check('Esc leaves everything as it was', state() === before && active() === 0 && global.display.focus_window === report,
        `${before} --- ${state()}`);

    // keyboard
    await open();
    await press(Clutter.KEY_Right);
    check('Right goes to the next', focused() === 'Letter', focused());
    await press(Clutter.KEY_End);
    check('End to the last', focused() === 'Notes', focused());
    await press(Clutter.KEY_Tab);
    check('Tab goes round', focused() === 'Report', focused());
    await press(Clutter.KEY_Shift_L, Clutter.KEY_Tab);
    check('Shift+Tab backwards', focused() === 'Notes', focused());
    await press(Clutter.KEY_Home);
    await press(Clutter.KEY_Right);
    await film(`flow-apps-pick-${size}`, () => press(Clutter.KEY_Return), {slow: 200, ms: 35});
    await closed();
    check('Enter goes to the window on its workspace', active() === 1 && global.display.focus_window === letter,
        `${active()} ${global.display.focus_window?.title}`);

    // picked from another workspace, then called back while it is still closing
    await go(0);
    report.activate(global.get_current_time());
    await sleep(300);
    await open();
    await press(Clutter.KEY_Right);
    await slowly(async () => {
        await press(Clutter.KEY_Return);
        const actor = overview()._actor;
        await open();
        const marked = overview()._tiles.filter(t => t.mark.visible).map(t => t.window.title).join();
        check('called back half way, the mark is on the new workspace',
            actor && overview()._actor === actor && active() === 1 && marked === 'Letter', `${active()} ${marked}`);
    });
    await press(Clutter.KEY_Escape);
    await closed();

    // filter
    await open();
    await type('repo');
    await sleep(400);
    check('typing filters by title', titles() === 'Report' && focused() === 'Report', `${titles()} ${focused()}`);
    await shot(`flow-apps-filter-${size}`);
    await press(Clutter.KEY_Escape);
    await sleep(300);
    check('Esc clears the filter first', !!overview()._grab && titles() === 'Report,Letter,Notes', titles());
    await type('music');
    await sleep(300);
    check('and by workspace name', titles() === 'Notes', titles());
    await type('zzz');
    await sleep(300);
    check('nothing found is fine', titles() === '' && overview()._status.text.includes('0 of 3'), overview()._status.text);
    await press(Clutter.KEY_Return);
    check('Enter then does nothing', !!overview()._grab);
    await press(Clutter.KEY_BackSpace);
    await press(Clutter.KEY_BackSpace);
    await press(Clutter.KEY_BackSpace);
    await sleep(300);
    check('Backspace widens it again', titles() === 'Notes' && focused() === 'Notes', titles());
    await press(Clutter.KEY_Return);
    await closed();
    check('Enter takes the match', active() === 2 && global.display.focus_window?.title === 'Notes');

    // mouse, minimised
    report.minimize();
    await sleep(500);
    await open();
    await pointer.click(...pointer.center(overview()._tiles[0].button));
    await closed();
    check('a click opens it, minimised or not', active() === 0 && !report.minimized && global.display.focus_window === report);
    await open();
    const area = Main.layoutManager.getWorkAreaForMonitor(overview()._monitor.index);
    await pointer.click(area.x + 5, area.y + area.height - 5);
    await closed();
    check('a click beside the cards closes', active() === 0 && Main.actionMode === 1, Main.actionMode);
    await other.open('x');
    await open();
    check('another app shows its own', titles() === 'elsewhere,x', titles());
    await press(...KEY.overview);
    await closed();
    check('the shortcut closes it too', !overview()._actor);
    other.tell('close', 'x');

    // things that happen meanwhile
    report.activate(global.get_current_time());
    await sleep(300);
    await open();
    one.tell('open', 'Late');
    check('a window that opens joins in', await until(() => titles().includes('Late'), 5000), titles());
    one.tell('close', 'Late');
    check('one that closes leaves', await until(() => titles() === 'Report,Letter,Notes', 5000), titles());
    await sleep(300);
    Main.overview.show();
    await sleep(800);
    check('GNOME’s overview takes over', !overview()._actor && Main.overview.visible);
    Main.overview.hide();
    await sleep(800);

    // interrupted
    report.activate(global.get_current_time());
    await sleep(300);
    await slowly(async () => {
        await press(...KEY.overview);
        const opening = overview()._tiles[0].preview.scale_x;
        await press(...KEY.overview);
        const closing = overview()._tiles[0].preview;
        check('it can be closed half way', !!overview()._actor && !overview()._grab && opening !== 1 && closing.scale_x !== 1,
            `${opening} ${closing.scale_x}`);
        await press(...KEY.overview);
        check('and turns round again', !!overview()._grab && overview()._tiles[0].preview === closing);
    });
    check('it arrives in place', await until(() => overview()._tiles.every(t => t.preview.scale_x === 1 &&
        t.preview.opacity === 255 && t.card.opacity === 255), 12000));
    await press(Clutter.KEY_Escape);
    await press(...KEY.overview);
    ext._settings.set_boolean('module-flow', false);
    check('off while it is moving: gone at once, keyboard free', Main.actionMode === 1 &&
        !Main.layoutManager.uiGroup.get_children().some(c => c.get_children().some(d => d.has_style_class_name?.('sp-flow-header'))));
    ext._settings.set_boolean('module-flow', true);
    await sleep(300);

    // many windows, light, dark, high contrast, large text, no animations
    for (let i = 1; i <= 9; i++) {
        await go(i % 4);
        await one.open(`Document ${i}`, ['600x400', '900x560', '420x620'][i % 3]);
    }
    await go(0);
    report.activate(global.get_current_time());
    await sleep(500);
    const time = await frameTimes(open);
    log(`12 windows at ${size}: ${JSON.stringify(time)}`);
    check('twelve windows open within the frame budget', time.median < 8, JSON.stringify(time));
    await shot(`flow-apps-12-${size}`);
    const start = focused();
    await press(Clutter.KEY_Down);
    const down = focused();
    await press(Clutter.KEY_Up);
    check('Down and Up move between rows', down !== start && focused(), `${start} ${down} ${focused()}`);
    iface.set_string('color-scheme', 'prefer-light');
    await sleep(700);
    await shot(`flow-apps-12-light-${size}`);
    await press(Clutter.KEY_Escape);
    await closed();
    iface.set_double('text-scaling-factor', 1.5);
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'}).set_boolean('high-contrast', true);
    iface.set_boolean('enable-animations', false);
    await sleep(1000);
    await press(...KEY.overview);
    check('animations off: in place at once', overview()._tiles.every(t => t.preview.scale_x === 1 && t.card.opacity === 255));
    check('large text fits', overview()._tiles.every(t => {
        const [, need] = t.caption.get_preferred_height(-1);
        return t.caption.height + 1 >= need && t.card.y + t.card.height <= area.y + area.height &&
            t.card.x >= area.x && t.card.x + t.card.width <= area.x + area.width;
    }));
    await sleep(200);
    await shot(`flow-apps-12-contrast-${size}`);
    await press(Clutter.KEY_Escape);
    check('and gone at once', !overview()._actor);
    iface.set_boolean('enable-animations', true);
    iface.set_double('text-scaling-factor', 1);
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'}).set_boolean('high-contrast', false);

    await sleep(500);
    const left = await leftovers(ext, 20, async i => {
        ext._modules.get('flow')._overview.toggle();
        if (i % 4 === 0)
            await sleep(120);
    });
    check('20 times on and off while open leaves nothing', left === '' && Main.actionMode === 1, `${left} ${Main.actionMode}`);
    check('no window lost its place', at(1) && find('Letter').get_workspace().index() === 1);
}
