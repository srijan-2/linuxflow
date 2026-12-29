// What the dock does: contents, clicks, workspaces, pinning, keyboard, previews, badges, and leaving no trace.
// run: KILL=500
// run: SIZE=1280x720 KILL=500
// expect: cannot be safely stored
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, log, pointer, press, shot, sleep, until} from '../harness/lib.js';
import {app, at, find, icon, id, place, setup, start, wm} from './dock/apps.js';

const [W, H] = env('SIZE')[0].split('x').map(Number);
const away = () => pointer.move(W / 2, H / 3);
const focused = () => global.display.focus_window?.title;
const pinned = () => global.settings.get_strv('favorite-apps').map(i => i.slice(5, -8)).join();
const go = async i => {
    at(i).activate(global.get_current_time());
    await sleep(500);
};

export async function run({windows}) {
    const {ext, settings, dock} = await setup(['Files', 'Web', 'Solo', 'Calc'], {singles: ['Solo'], others: ['Music', 'Mail']});
    const bar = () => dock._bar;
    const shown = () => bar()._parts.map(({actor}) => actor.app?.get_name() ?? (actor.button ? 'grid' : '|')).join();
    const click = async (name, button) => {
        await pointer.click(...place(dock, name), button);
        await away();
    };
    const count = name => app(name).get_windows().length;
    const marks = name => {
        const item = icon(dock, name);
        return `${item._lume.visible ? 'lume' : ''}${'.'.repeat(item._dots.filter(d => d.visible).length)}`;
    };
    const drawn = title => until(() => find(title)?.get_frame_rect().width > 0, 20000);
    // a window in the way hides the dock, which is another test's business
    settings.set_string('visibility', 'always');

    check('pinned apps in order, then all apps', shown() === 'Files,Web,Solo,Calc,grid', shown());

    // starting, marks, clicking
    await click('Files');
    check('a click starts the app, the icon says so', icon(dock, 'Files').launching);
    check('its window opens', await drawn('Files 1'));
    check('that ends the wait', await until(() => !icon(dock, 'Files').launching, 2000));
    await until(() => marks('Files') === 'lume');
    check('one window: the light', marks('Files') === 'lume', marks('Files'));
    await sleep(500);
    await click('Files');
    check('clicking the active app minimises its only window', await until(() => find('Files 1').minimized));
    const [known, rect] = find('Files 1').get_icon_geometry();
    const [mx, my] = place(dock, 'Files');
    check('towards its icon', known && Math.abs(rect.x + rect.width / 2 - mx) < 2 && Math.abs(rect.y + rect.height / 2 - my) < 2,
        `${known} ${rect?.x},${rect?.y} ${mx},${my}`);
    await sleep(500);
    await click('Files');
    check('and brings it back', await until(() => !find('Files 1').minimized && focused() === 'Files 1'), focused());
    settings.set_boolean('minimize-active', false);
    await sleep(300);
    await click('Files');
    await sleep(300);
    check('unless that is turned off', !find('Files 1').minimized);
    settings.reset('minimize-active');

    await click('Files', Clutter.BUTTON_MIDDLE);
    check('middle click opens a new window', await drawn('Files 2'));
    await sleep(500);
    const keyboard = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const key = async (k, down) => {
        keyboard.notify_keyval(GLib.get_monotonic_time(), k, down ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED);
        await sleep(100);
    };
    await key(Clutter.KEY_Control_L, true);
    await click('Files');
    await key(Clutter.KEY_Control_L, false);
    check('so does Ctrl+click', await drawn('Files 3'));
    await until(() => marks('Files') === 'lume..');
    check('three windows: the light and two marks', marks('Files') === 'lume..', marks('Files'));
    check('screen readers hear it', icon(dock, 'Files').button.accessible_name === 'Files, 3 windows', icon(dock, 'Files').button.accessible_name);
    const seen = new Set([focused()]);
    for (let i = 0; i < 2; i++) {
        await sleep(400);
        await click('Files');
        await sleep(400);
        seen.add(focused());
    }
    check('clicking on goes through its windows', seen.size === 3, [...seen]);

    // an app that is not pinned
    await start('Music');
    await until(() => shown() === 'Files,Web,Solo,Calc,|,Music,grid');
    check('a running app that is not pinned comes after a line', shown() === 'Files,Web,Solo,Calc,|,Music,grid', shown());
    check('the light moves to it', await until(() => marks('Music') === 'lume' && marks('Files') === '...'), marks('Files'));

    // only this workspace
    await click('Solo');
    await drawn('Solo 1');
    await sleep(500);
    await go(1);
    await until(() => shown() === 'Files,Web,Solo,Calc,grid');
    check('another workspace: no marks, no other apps', shown() === 'Files,Web,Solo,Calc,grid' && marks('Files') === '', `${shown()} ${marks('Files')}`);
    await click('Files');
    check('an app that is open elsewhere opens a new window here', await drawn('Files 4') &&
        find('Files 4').get_workspace() === at(1) && wm.get_active_workspace_index() === 1);
    await sleep(500);
    await click('Solo');
    check('a one-window app comes here', await until(() => find('Solo 1').get_workspace() === at(1) && focused() === 'Solo 1') &&
        count('Solo') === 1 && wm.get_active_workspace_index() === 1);
    check('and nothing is left waiting', await until(() => !icon(dock, 'Solo').launching, 2000));
    settings.set_boolean('this-workspace', false);
    check('with all workspaces: its other windows are marked too', await until(() => marks('Files') === '...' && shown().includes('Music')), marks('Files'));
    await go(2);
    await click('Files');
    check('still no jump', await drawn('Files 5') && find('Files 5').get_workspace() === at(2) && wm.get_active_workspace_index() === 2);
    settings.reset('this-workspace');
    await go(0);

    // pinning and dragging
    await until(() => shown().includes('Music'));
    await sleep(600);
    const drag = async (from, to) => {
        await pointer.move(...from);
        await pointer.button(true);
        await pointer.move(...to, 14);
        await sleep(300);
    };
    await drag(place(dock, 'Files'), place(dock, 'Solo'));
    check('while dragging, the others make room', shown() === 'Web,Solo,Files,Calc,|,Music,grid', shown());
    await shot(`dock-drag-${env('SIZE')[0]}`);
    await pointer.button(false);
    check('dropping an icon moves it', await until(() => pinned() === 'Web,Solo,Files,Calc'), pinned());
    await sleep(500);
    check('nothing is started by that', !['Web', 'Calc'].some(count));
    await drag(place(dock, 'Music'), place(dock, 'Solo'));
    await pointer.button(false);
    check('dragging a running app among the pinned ones pins it', await until(() => pinned() === 'Web,Music,Solo,Files,Calc'), pinned());
    await sleep(500);
    await drag(place(dock, 'Web'), [W / 2, H / 3]);
    await pointer.button(false);
    await until(() => !bar()._drag);
    check('dropped elsewhere it goes back', pinned() === 'Web,Music,Solo,Files,Calc' && shown().startsWith('Web,Music'), `${pinned()} ${shown()}`);
    await sleep(400);

    // GNOME's menu
    await click('Music', Clutter.BUTTON_SECONDARY);
    const menu = () => icon(dock, 'Music').menu;
    check('right click opens the menu', await until(() => menu()?.isOpen));
    const entry = text => menu()._getMenuItems().flatMap(i => i._getMenuItems?.() ?? i).find(i => i.visible && i.label?.text.startsWith(text));
    check('without Flow it has nothing about workspaces', !entry('Always'));
    await sleep(300);
    await pointer.click(...pointer.center(entry('Unpin')));
    check('Unpin works', await until(() => pinned() === 'Web,Solo,Files,Calc'), pinned());
    ext._settings.set_boolean('module-flow', true);
    await sleep(500);
    await click('Music', Clutter.BUTTON_SECONDARY);
    await until(() => menu()?.isOpen);
    await sleep(300);
    check('with Flow it offers the workspace', !!entry('Always Open on “Code”'));
    await pointer.click(...pointer.center(entry('Always')));
    check('and Flow knows', await until(() => ext._modules.get('flow').isAssigned(app('Music'), at(0))));
    ext._settings.set_boolean('module-flow', false);
    await sleep(500);

    // keyboard only
    find('Files 3').activate(global.get_current_time());
    await sleep(400);
    await key(Clutter.KEY_Control_L, true);
    await key(Clutter.KEY_Alt_L, true);
    await key(Clutter.KEY_Tab, true);
    await key(Clutter.KEY_Tab, false);
    const chosen = () => Main.ctrlAltTabManager._popup?._selectedIndex;
    const wanted = Main.ctrlAltTabManager._popup?._items.findIndex(i => i.name === 'Dock');
    check('Ctrl+Alt+Tab lists the dock', wanted >= 0);
    for (let i = 0; i < 6 && chosen() !== wanted; i++) {
        await key(Clutter.KEY_Tab, true);
        await key(Clutter.KEY_Tab, false);
    }
    await key(Clutter.KEY_Alt_L, false);
    await key(Clutter.KEY_Control_L, false);
    const on = name => icon(dock, name).button === global.stage.key_focus;
    check('and goes to the first icon', await until(() => on('Web')), String(global.stage.key_focus));
    await press(Clutter.KEY_Right);
    await press(Clutter.KEY_Right);
    check('arrow keys move', on('Files'), String(global.stage.key_focus));
    await sleep(300);
    await shot(`dock-focus-${env('SIZE')[0]}`);
    await press(Clutter.KEY_Up);
    const cards = () => bar()._previews.box.get_children();
    check('up goes to its windows', await until(() => bar()._previews.item && cards().length === 3 && bar()._previews.focused), cards().length);
    await press(Clutter.KEY_Delete);
    check('Delete closes one', await until(() => count('Files') === 4 && cards().length === 2), count('Files'));
    check('and the keyboard stays there', await until(() => bar()._previews.focused), String(global.stage.key_focus));
    await key(Clutter.KEY_Delete, true);
    await sleep(1500); // long enough for the key to repeat many times
    await key(Clutter.KEY_Delete, false);
    check('holding it down closes one, not all', await until(() => count('Files') === 3 && cards().length === 1), count('Files'));
    await press(Clutter.KEY_Escape);
    check('Esc goes back to the icon', await until(() => !bar()._previews.item && on('Files')), String(global.stage.key_focus));
    await press(Clutter.KEY_Menu);
    check('the menu key opens the menu', await until(() => icon(dock, 'Files').menu?.isOpen));
    await press(Clutter.KEY_Escape);
    await until(() => !icon(dock, 'Files').menu.isOpen);
    check('Esc closes it and returns', await until(() => on('Files')), String(global.stage.key_focus));
    await press(Clutter.KEY_Escape);
    check('Esc again returns to the window', await until(() => !global.stage.key_focus && !!focused()), focused());
    Main.ctrlAltTabManager.focusGroup(Main.ctrlAltTabManager._items.find(i => i.name === 'Dock'), global.get_current_time());
    await press(Clutter.KEY_Return);
    check('Enter starts an app', await drawn('Web 1'));
    await sleep(500);

    // previews with the pointer
    app('Files').open_new_window(-1);
    check('a second window again', await until(() => count('Files') === 4), count('Files'));
    await sleep(1000);
    await pointer.move(...place(dock, 'Files'), 4);
    check('previews show each window here', await until(() => bar()._previews.item === icon(dock, 'Files') && cards().length === 2), cards().length);
    let closed = 0;
    const watch = bar()._previews.box.connect('notify::visible', () => closed++);
    await pointer.move(...place(dock, 'Solo'), 3);
    await pointer.move(...place(dock, 'Web'), 3);
    await until(() => bar()._previews.item === icon(dock, 'Web'));
    await pointer.move(...place(dock, 'Files'), 6);
    await until(() => bar()._previews.item === icon(dock, 'Files'));
    log(`note: over an app without windows the previews close, seen ${closed} times`);
    bar()._previews.box.disconnect(watch);
    await sleep(400);
    const card = title => cards().find(c => c.accessible_name.startsWith(title));
    const other = cards().map(c => c.accessible_name).find(t => t !== focused());
    await pointer.move(...pointer.center(card(other)), 6);
    await sleep(500);
    check('they stay while the pointer is on them', !!bar()._previews.item);
    await pointer.click(...pointer.center(card(other)));
    check('a click on one goes to it', await until(() => focused() === other), focused());
    await away();
    await sleep(500);
    await pointer.move(...place(dock, 'Web'), 4);
    await until(() => bar()._previews.item === icon(dock, 'Web'));
    await sleep(400);
    const close = cards()[0].child.get_last_child().get_last_child();
    await pointer.click(...pointer.center(close));
    check('the cross closes a window', await until(() => !find('Web 1')));
    check('and the empty list goes', await until(() => !bar()._previews.item && !bar()._previews.box.visible));
    await away();

    // what apps report, from another process
    const python = `
import sys, time
from gi.repository import Gio, GLib
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
def tell(app, body):
    bus.emit_signal(None, '/x', 'com.canonical.Unity.LauncherEntry', 'Update', body)
v = GLib.Variant
tell('', v('(sa{sv})', ('application://${id('Calc')}', {'count': v('x', 5), 'count-visible': v('b', True)})))
tell('', v('(sa{sv})', ('application://no.such.app.desktop', {'count': v('x', 5), 'count-visible': v('b', True)})))
tell('', v('(sa{sv})', ('../../x', {'count': v('x', 5)})))
tell('', v('(sa{sv})', ('application://${id('Calc')}', {'count': v('s', 'many'), 'urgent': v('i', 1), 'progress': v('s', '')})))
tell('', v('(ss)', ('application://${id('Calc')}', 'nonsense')))
tell('', v('(sa{sv})', ('application://${id('Web')}', {'progress': v('d', 7.5), 'progress-visible': v('b', True)})))
bus.flush_sync()
time.sleep(60)`;
    const sender = Gio.Subprocess.new(['/usr/bin/python3', '-c', python], Gio.SubprocessFlags.NONE);
    check('a badge shows the count', await until(() => icon(dock, 'Calc')._badge.visible && icon(dock, 'Calc')._badge.text === '5'));
    await until(() => icon(dock, 'Web')._track);
    check('wrong types are ignored, progress has limits', icon(dock, 'Calc')._badge.text === '5' && !icon(dock, 'Calc')._urgent &&
        icon(dock, 'Web').button.accessible_name.endsWith('100 %'), icon(dock, 'Web').button.accessible_name);
    check('screen readers hear the count', icon(dock, 'Calc').button.accessible_name === 'Calc, 5 unread', icon(dock, 'Calc').button.accessible_name);
    check('unknown apps are not kept', bar()._badges._senders.size === 1 &&
        [...bar()._badges._senders.values()][0].entries.size === 2);
    sender.force_exit();
    check('when the sender goes, so do its badges', await until(() => !icon(dock, 'Calc')._badge.visible && !icon(dock, 'Web')._track &&
        !bar()._badges._senders.size));

    // the app grid button
    await click('app-grid');
    check('the last button shows all apps', await until(() => Main.overview.visible && Main.overview.dash.showAppsButton.checked));
    check('in the overview there is only one dock', await until(() => !bar()._slider.visible && !bar()._present.visible));
    await sleep(500);
    await shot(`dock-overview-${env('SIZE')[0]}`);
    Main.overview.hide();
    check('afterwards it is back', await until(() => !Main.overview.visible && bar()._shown));
    await sleep(500);

    // no animations
    St.Settings.get().inhibit_animations();
    await pointer.move(...place(dock, 'Calc'));
    await sleep(100);
    check('without animations the lens is there at once', bar()._zoom.value === 1);
    icon(dock, 'Calc').launch();
    check('and starting shows without motion', icon(dock, 'Calc')._lume.visible && !icon(dock, 'Calc')._lume.get_transition('translation-x'));
    icon(dock, 'Calc').stopLaunch();
    St.Settings.get().uninhibit_animations();
    await away();

    await broken(ext, dock, bar);
    await traces(ext, bar, windows);
}

async function broken(ext, dock, bar) {
    const path = '/org/gnome/shell/extensions/spaces/dock/';
    const write = (key, value) => Gio.Subprocess.new(['dconf', 'write', path + key, value], Gio.SubprocessFlags.NONE).wait(null);
    write('position', "'sideways'");
    write('icon-size', '9999');
    write('magnification', "'big'");
    write('visibility', '7');
    write('switched-off', "{'evil@evil': true}");
    await sleep(500);
    ext._settings.set_boolean('module-dock', false);
    await sleep(200);
    ext._settings.set_boolean('module-dock', true);
    await sleep(500);
    const now = ext._modules.get('dock')?._bar;
    check('broken settings: the defaults', now?._side === 'bottom' && now._metrics.icon <= 48 && now._magnify === 1.5, ext._modules.errors.get('dock'));
    ext._settings.set_boolean('module-dock', false);
    await sleep(200);
    check('and a forged record enables nothing', !global.settings.get_strv('enabled-extensions').includes('evil@evil'));
    for (const key of ['position', 'icon-size', 'magnification', 'visibility'])
        Gio.Subprocess.new(['dconf', 'reset', path + key], Gio.SubprocessFlags.NONE).wait(null);
    await sleep(300);
}

async function traces(ext, _bar, windows) {
    const owned = () => Gio.DBus.session.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'NameHasOwner',
        new GLib.Variant('(s)', ['com.canonical.Unity']), null, 0, -1, null).deepUnpack()[0];
    const state = () => [Main.uiGroup.get_n_children(), Main.layoutManager._trackedActors.length, Main.ctrlAltTabManager._items.length,
        DND.dragMonitors.length, Main.messageTray.getSources().length, owned(), windows().some(w => w.get_icon_geometry()[0])].join();
    const main = ext._settings;
    const fresh = async () => {
        main.set_boolean('module-dock', true);
        await sleep(600);
        return ext._modules.get('dock');
    };
    await sleep(500);
    const before = state();
    for (let i = 0; i < 20; i++) {
        main.set_boolean('module-dock', true);
        await sleep(i % 4 * 60);
        main.set_boolean('module-dock', false);
    }
    await sleep(500);
    check('20 times on and off leaves nothing', state() === before, `${before} -> ${state()}`);

    let dock = await fresh();
    await pointer.move(...place(dock, 'Calc'), 3);
    icon(dock, 'Calc').launch();
    await sleep(30);
    main.set_boolean('module-dock', false);
    await sleep(300);
    check('off while magnifying and starting an app', state() === before, `${before} -> ${state()}`);

    dock = await fresh();
    await pointer.move(...place(dock, 'Web'));
    await pointer.button(true);
    await pointer.move(...place(dock, 'Calc'), 8);
    check('dragging', !!dock._bar._drag);
    main.set_boolean('module-dock', false);
    await sleep(100);
    await pointer.button(false);
    await sleep(400);
    check('off in the middle of a drag', state() === before && Main.modalCount === 0, `${before} -> ${state()}`);

    dock = await fresh();
    await pointer.click(...place(dock, 'Files'), Clutter.BUTTON_SECONDARY);
    await until(() => icon(dock, 'Files').menu?.isOpen);
    main.set_boolean('module-dock', false);
    await sleep(400);
    check('off with the menu open', state() === before && Main.modalCount === 0, `${before} -> ${state()} ${Main.modalCount}`);

    dock = await fresh();
    await pointer.move(W / 2, H / 3);
    await pointer.move(...place(dock, 'Files'), 3);
    await until(() => dock._bar._previews.item);
    main.set_boolean('module-dock', false);
    await sleep(400);
    check('off with previews open', state() === before, `${before} -> ${state()}`);
}
