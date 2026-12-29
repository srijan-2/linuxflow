// SPDX-License-Identifier: GPL-2.0-or-later
// Several profiles with real GTK clients. First run: two monitors, everything from saving to preferences.
// Second run: a new login (same HOME) with a smaller screen and the second monitor gone.
// run: SIZE=1920x1080,1280x720 SPIKE_HOME=/tmp/spaces-test-profiles
// run: SIZE=1280x720 SPIKE_HOME=/tmp/spaces-test-profiles
// expect: unreadable layout|part could not be|test failure, expected
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check as print1, log, pointer, press, shot, sleep, spaces, toggle, SPACES, type, until} from '../harness/lib.js';

const check = (name, ok, got = '') => print1(name, ok, `${got}`.replaceAll('\n', ' | '));
const data = GLib.get_user_data_dir();
const launches = `${data}/launches`;
const read = path => GLib.file_test(path, GLib.FileTest.EXISTS)
    ? new TextDecoder().decode(GLib.file_get_contents(path)[1]) : '';
const launched = id => read(launches).split('\n').filter(l => l === id).length;
const windows = () => global.display.list_all_windows();
const win = title => windows().find(w => w.title === title && w.get_frame_rect().width); // once it is drawn
const ws = global.workspace_manager;
const at = w => w.get_workspace().index();
const now = () => global.get_current_time();
const state = () => windows().map(w => {
    const r = w.get_frame_rect();
    return [w.title, w.get_monitor(), w.is_on_all_workspaces() ? 'all' : at(w), r.x, r.y, r.width, r.height, w.get_maximized(), w.minimized].join();
}).sort().join('\n');

// test.Edit can open new windows, the others cannot
function install(id, titles) {
    const run = (...args) => `env WAYLAND_DISPLAY=spikes-0 GDK_BACKEND=wayland gjs ${data}/app.js ${id} ${args.join(' ')}`;
    GLib.file_set_contents(`${data}/applications/test.${id}.desktop`, `[Desktop Entry]
Type=Application
Name=${id}
StartupNotify=true
Icon=org.gnome.TextEditor
Exec=${run(...titles)}
${id === 'Edit' ? `Actions=new-window;

[Desktop Action new-window]
Name=New Window
Exec=${run('new')}
` : ''}`);
}

function installAll() {
    GLib.mkdir_with_parents(`${data}/applications`, 0o700);
    GLib.file_set_contents(`${data}/app.js`, `imports.gi.versions.Gtk = '4.0';
const {Gtk, Gio} = imports.gi;
const [id, ...titles] = ARGV;
const app = new Gtk.Application({application_id: 'test.' + id, flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('startup', () => {
    const stream = Gio.File.new_for_path('${launches}').append_to(Gio.FileCreateFlags.NONE, null);
    stream.write((titles[0] === 'new' ? 'new window ' : '') + id + '\\n', null);
    stream.close(null);
});
app.connect('activate', () => titles.forEach(title =>
    new Gtk.ApplicationWindow({application: app, title, default_width: 500, default_height: 300}).present()));
app.run([]);`);
    install('Edit', ['edit']);
    install('Pair', ['p1', 'p2']);
    install('Solo', ['solo']);
    install('Game', ['game']);
    install('Chat', ['chat']);
}

const system = Shell.AppSystem.get_default();
const start = id => system.lookup_app(`test.${id}.desktop`).launch(now(), -1, Shell.AppLaunchGpu.APP_PREF);
const close = async (...titles) => {
    titles.forEach(t => win(t)?.delete(now()));
    await until(() => !titles.some(win));
};

let session, own, indicator, report;
const summary = () => JSON.stringify(session.entries.map(e => [e.app, e.workspace, e.status, e.detail]));
const status = app => session.entries.filter(e => e.app === app).map(e => e.status).join();
const restore = async id => {
    const ok = session.restore(id);
    await until(() => !session.running, 45000);
    await sleep(300);
    return ok;
};
const named = name => session.profiles().find(p => p.name === name);
const names = () => Array.from({length: ws.n_workspaces}, (_, i) => indicator._workspaces.name(i)).join();

async function begin() {
    const ext = await spaces();
    ({_session: session, _indicator: indicator, _report: report} = ext);
    own = session._own;
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await until(() => system.lookup_app('test.Chat.desktop'));
    await sleep(300);
}

export async function run() {
    if (global.display.get_n_monitors() === 1) {
        await secondLogin();
        return;
    }
    // an earlier run may have stopped half way
    GLib.spawn_command_line_sync(`rm -rf ${data}/spaces ${launches}`);
    GLib.spawn_command_line_sync('dconf reset -f /org/gnome/shell/extensions/spaces/');
    installAll();
    // what Spaces 0.1 left behind
    GLib.mkdir_with_parents(`${data}/spaces`, 0o700);
    const old = JSON.stringify({version: 1, savedAt: '2026-12-25T10:00:00.000Z', workspaces: [{id: 'x', name: 'Old'}],
        windows: [{appId: 'test.Solo.desktop', appName: 'Solo', wmClass: 'test.Solo', title: 'solo', workspace: 0,
            rect: {x: 0, y: 0, w: 0.5, h: 0.5}, maximized: 0, fullscreen: false, minimized: false, sticky: false}]});
    GLib.file_set_contents(`${data}/spaces/layout.json`, old);
    await begin();

    check('K1 the 0.1 layout is the first profile, its file is kept',
        session.profiles().map(p => `${p.name} ${p.windows}`).join() === 'My layout 1' && read(`${data}/spaces/layout.json`) === old);

    await profilesAndContents();
    await switching();
    await partial();
    await parts();
    await looks();
    await preferences();

    // for the next run: a profile whose window is on the second monitor
    session.setLogin(null);
    await close('game', 'chat');
    await restore(named('Work').id);
    log('note: before the next login', summary());
}

async function profilesAndContents() {
    ['Edit', 'Pair', 'Solo'].forEach(start);
    check('stand-in apps start', await until(() => ['edit', 'p1', 'p2', 'solo'].every(win)));
    while (ws.n_workspaces < 2)
        ws.append_new_workspace(false, now());
    await sleep(1500);
    const spaceNames = ['Code', 'Web'];
    spaceNames.forEach((n, i) => indicator._workspaces.rename(ws.get_workspace_by_index(i), n));
    win('edit').move_resize_frame(true, 0, 32, 960, 1048);
    win('p1').move_resize_frame(true, 960, 32, 960, 524);
    win('p2').move_resize_frame(true, 400, 300, 800, 500);
    win('p2').change_workspace_by_index(1, false);
    win('solo').move_to_monitor(1);
    win('solo').move_resize_frame(true, 2000, 100, 640, 400);
    await sleep(800);

    // save as, by keyboard only
    const focus = global.display.focus_window;
    indicator.saveAs();
    await sleep(400);
    await type('Work');
    await shot('profiles-save-as');
    await press(Clutter.KEY_Return);
    await sleep(400);
    const work = named('Work');
    check('K1 save as', work?.windows === 4 && session.current === work.id, JSON.stringify(session.profiles()));
    check('the dialog gives the focus back', global.display.focus_window === focus);
    const file = JSON.parse(read(session._store.path(work.id)));
    const solo = file.windows.find(w => w.appName === 'Solo');
    check('K2 screen is recorded', solo.monitor.connector && solo.monitor.vendor && !solo.monitor.primary && !solo.sticky, JSON.stringify(solo));
    check('K2 app, workspace and place are recorded', file.version === 2 && file.workspaces.map(w => w.name).join() === 'Code,Web' &&
        file.windows.find(w => w.title === 'p2').workspace === 1 && file.windows.find(w => w.title === 'edit').rect.w === 0.5, JSON.stringify(file));

    indicator.saveAs();
    await sleep(400);
    await type('Work');
    await press(Clutter.KEY_Return);
    await sleep(500);
    check('K1 a name that exists asks', indicator._dialog && named('Work').savedAt === work.savedAt);
    await shot('profiles-replace');
    await press(Clutter.KEY_Escape);
    await sleep(500);
    check('K1 Escape keeps the old one', !indicator._dialog && named('Work').savedAt === work.savedAt && session.profiles().length === 2);
    indicator.saveLayout();
    await sleep(400);
    await press(Clutter.KEY_Tab);
    await press(Clutter.KEY_Return);
    await sleep(500);
    check('K1 Replace saves over it', named('Work').savedAt > work.savedAt && session.profiles().length === 2);
    const copy = session.duplicate(work.id, 'Copy');
    session.rename(copy, 'Second copy');
    check('K1 duplicate and rename', named('Second copy')?.windows === 4 && !named('Copy'));
    session.remove(copy);
    check('K1 delete', session.profiles().map(p => p.name).join() === 'My layout,Work');
}

async function switching() {
    // the second environment uses the same workspaces under other names, and Solo elsewhere
    await close('edit', 'p1', 'p2');
    ['Game', 'Chat'].forEach(start);
    await until(() => win('game') && win('chat'));
    await sleep(800);
    ['Play', 'Talk'].forEach((n, i) => indicator._workspaces.rename(ws.get_workspace_by_index(i), n));
    win('chat').change_workspace_by_index(1, false);
    win('solo').move_to_monitor(0);
    await sleep(200);
    win('solo').change_workspace_by_index(1, false);
    win('solo').maximize(Meta.MaximizeFlags.BOTH);
    await sleep(800);
    const home = session.save(undefined, 'Home').id;
    const work = named('Work').id;
    GLib.unlink(launches);

    own.set_boolean('park', true);
    const t = GLib.get_monotonic_time();
    session.restore(work);
    log(`note: restore() takes ${((GLib.get_monotonic_time() - t) / 1000).toFixed(1)} ms`);
    check('K4 the box shows progress and leaves the focus alone', report._button.label === 'Stop' && !global.stage.key_focus);
    await sleep(100);
    await shot('profiles-report-running');
    await until(() => !session.running, 45000);
    await sleep(400);
    await shot('profiles-report');
    check('K3 Work is restored', session.entries.every(e => e.status === 'exact'), summary());
    check('K3 only what was missing is started', launched('Edit') === 1 && launched('Pair') === 1 && !launched('Solo'), read(launches));
    check('K3 the open window is reused, on its own screen again', win('solo').get_monitor() === 1 && !win('solo').get_maximized(), state());
    check('K3 nothing is closed', ['game', 'chat', 'solo', 'edit', 'p1', 'p2'].every(win));
    check('K3 the workspaces have their names again, others are parked', names() === 'Code,Web,Home' && at(win('game')) === 2 && at(win('chat')) === 2,
        `${names()}\n${state()}`);
    check('K3 the box says so', report._parked.text === '2 other windows moved to “Home”', report._parked.text);

    // again: nothing may move, not even back and forth
    const before = state(), count = launched('Edit') + launched('Pair');
    let moves = 0;
    const signals = windows().flatMap(w => ['size-changed', 'position-changed', 'workspace-changed', 'notify::minimized']
        .map(s => [w, w.connect(s, () => moves++)]));
    for (let i = 0; i < 3; i++)
        await restore(work);
    signals.forEach(([w, id]) => w.disconnect(id));
    check('K5 restoring again changes nothing', state() === before && !moves && names() === 'Code,Web,Home' &&
        launched('Edit') + launched('Pair') === count && session.entries.every(e => e.status === 'exact'), `${moves}\n${before}\n${state()}`);

    // back, and leave the rest alone this time
    own.set_boolean('park', false);
    await restore(home);
    check('K3 back to Home, others left where they are', session.entries.every(e => e.status === 'exact') && !session.parked &&
        ['edit', 'p1', 'p2'].every(win) && at(win('edit')) === 0 && at(win('game')) === 0 && names().startsWith('Play,Talk'), `${names()}\n${summary()}\n${state()}`);
    check('K5 still each app once', launched('Edit') === 1 && launched('Pair') === 1 && !launched('Game') && !launched('Chat') && !launched('Solo'), read(launches));
}

async function partial() {
    const work = named('Work').id;
    // one window of an app that cannot open another
    await close('p2');
    GLib.unlink(launches);
    await restore(work);
    check('K6 an open app with fewer windows is partial, not started', status('Pair') === 'exact,partial' || status('Pair') === 'partial,exact', summary());
    check('nothing started', !read(launches), read(launches));

    // two windows of an app that can
    start('Edit');
    await until(() => windows().filter(w => w.title === 'edit').length === 2);
    await sleep(800);
    const two = session.save(undefined, 'Two').id;
    win('edit').delete(now());
    await until(() => windows().filter(w => w.title === 'edit').length === 1);
    GLib.unlink(launches);
    await restore(two);
    check('K5 new windows are not asked for by default', status('Edit').includes('partial') && !read(launches), `${read(launches)} ${summary()}`);
    own.set_boolean('new-windows', true);
    await restore(two);
    check('K5 with the option the app is asked for exactly the missing one', status('Edit') === 'exact,exact' &&
        launched('new window Edit') === 1 && launched('Edit') === 0, `${read(launches)} ${summary()}`);
    await restore(two);
    check('K5 and not again', launched('new window Edit') === 1, read(launches));
    own.set_boolean('new-windows', false);
    session.remove(two);
    await close('new');

    // an app that is gone, then comes back: retry from the box, by keyboard
    await close('edit', 'game');
    GLib.unlink(launches);
    GLib.unlink(`${data}/applications/test.Edit.desktop`);
    await until(() => !system.lookup_app('test.Edit.desktop'));
    const edit = win('solo').get_frame_rect();
    await restore(work);
    check('K6 a missing app is reported, the rest continues', status('Edit') === 'failed' && status('Solo') === 'exact' &&
        session.entries.find(e => e.app === 'Edit').detail === 'not installed', summary());
    check('K4 Retry is offered', report._retry.visible && report._button.label === 'Dismiss');
    await shot('profiles-report-failed');
    install('Edit', ['edit']);
    await until(() => system.lookup_app('test.Edit.desktop'));
    const item = Main.ctrlAltTabManager._items.find(i => i.root === report._box);
    Main.ctrlAltTabManager.focusGroup(item, now());
    check('K4 the buttons take keyboard focus when asked to', global.stage.key_focus === report._retry, global.stage.key_focus);
    await press(Clutter.KEY_Return);
    check('K4 Retry runs', session.running);
    await until(() => !session.running, 45000);
    check('K4 Retry repairs what failed and only that', status('Edit') === 'exact' && launched('Edit') === 1 && !launched('Pair') &&
        !launched('Solo') && win('solo').get_frame_rect().equal(edit), `${summary()} ${read(launches)}`);
    global.stage.set_key_focus(null);

    // cancel
    await close('edit', 'p1');
    GLib.unlink(launches);
    session.restore(work);
    await sleep(500);
    session.stop();
    const left = [session.running, session._timers.size, session.entries.filter(e => e.status === 'stopped').length];
    check('K4 cancel stops at once', !left[0] && !left[1] && left[2] >= 2, `${left} ${summary()}`);
    await until(() => win('edit') && win('p1') && win('p2'));
    await sleep(2500);
    check('K4 and nothing is moved later', win('p2') && at(win('p2')) === ws.get_active_workspace_index(), state());
    check('K4 retry goes on from there', session.retry() === true);
    await until(() => !session.running, 45000);
    check('K4 without starting anything twice', session.entries.every(e => e.status === 'exact') && launched('Pair') === 1, `${summary()} ${read(launches)}`);

    // the window's app is asked nothing while it is still starting
    await close('edit');
    GLib.unlink(launches);
    start('Edit');
    await sleep(20);
    session.restore(work);
    await until(() => !session.running, 45000);
    check('K5 an app that is just starting is not started again', launched('Edit') === 1 && status('Edit') === 'exact', `${read(launches)} ${summary()}`);
}

async function parts() {
    const id = named('Work').id;
    let got = null;
    session.addPart('test-tiling', {
        save: list => ({groups: [list.findIndex(w => w.title === 'p1')]}),
        restore: (part, list) => (got = list[part.groups[0]]?.title),
    });
    session.addPart('test-broken', {
        save() { throw new Error('test failure, expected'); },
        restore() {},
    });
    session.save(id);
    await restore(id);
    check('parts get their data back, with the windows in order', got === 'p1', got);
    session.removePart('test-tiling');
    session.removePart('test-broken');
    session.save(id);
    check('saving without the part keeps its data', !!session._store.load(id).extras['test-tiling']);

    const file = `${data}/export.json`;
    session.exportTo(id, file);
    check('K7 export has no titles', !read(file).includes('"p1"') && !read(file).includes('test-tiling') && read(file).includes('test.Pair.desktop'));
    const copy = session.importFrom(file);
    check('K7 import', named('Work 2')?.id === copy && session.profiles().find(p => p.id === copy).windows === named('Work').windows);
    const before = state();
    GLib.unlink(launches);
    await restore(copy);
    check('K7 an imported profile restores onto what is open', session.entries.every(e => e.status === 'exact') && !read(launches) &&
        ['edit', 'p1', 'p2', 'solo'].every(t => state().includes(before.split('\n').find(l => l.startsWith(t)).split(',').slice(3).join())), `${summary()}\n${before}\n${state()}`);
    GLib.file_set_contents(file, read(file).replace('test.Pair.desktop', '../../evil.desktop'));
    let refused = '';
    try {
        session.importFrom(file);
    } catch (e) {
        refused = e.message;
    }
    check('K7 a hostile one is refused', refused === 'not a Spaces profile (appId)' && session.profiles().length === 4, refused);
    session.remove(copy);
}

async function looks() {
    session.duplicate(named('Work').id, 'Conference talk with a very long name that does not fit');
    await sleep(300);
    indicator.menu.open();
    await sleep(500);
    await shot('profiles-menu');
    const more = indicator.menu._getMenuItems().find(i => i.menu);
    check('the menu lists the other profiles', more?.menu._getMenuItems().length === 3, more?.menu._getMenuItems().length);
    more.menu.open();
    await sleep(500);
    await shot('profiles-menu-open');
    indicator.menu.close();
    await sleep(300);
    session.remove(named('Conference talk with a very long name that does not fit').id);
    const time = run => {
        const from = GLib.get_monotonic_time();
        for (let i = 0; i < 20; i++)
            run();
        return ((GLib.get_monotonic_time() - from) / 20000).toFixed(2);
    };
    log(`note: ms each: profiles() ${time(() => session.profiles())}, box ${time(() => report.show(session))}, menu ${time(() => indicator.update())}`);

    GLib.unlink(`${data}/applications/test.Edit.desktop`);
    await until(() => !system.lookup_app('test.Edit.desktop'));
    await close('edit');
    await restore(named('Work').id);
    Main.overview.show();
    await sleep(900);
    await shot('profiles-report-overview');
    const strip = Main.overview._overview.controls._thumbnailsBox;
    const [, y] = strip.get_transformed_position();
    check('in the overview the box is clear of the cards', report._box.y > y + strip.height, `${report._box.y} ${y} ${strip.height}`);
    Main.overview.hide();
    await sleep(700);
    check('back in its corner after the overview', report._box.y < 60, report._box.y);

    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    iface.set_string('color-scheme', 'prefer-light');
    iface.set_double('text-scaling-factor', 1.5);
    await sleep(800);
    report.show(session);
    await sleep(300);
    await shot('profiles-report-light-large');
    iface.reset('text-scaling-factor');
    iface.reset('color-scheme');
    install('Edit', ['edit']);
    await until(() => system.lookup_app('test.Edit.desktop'));
    session.retry();
    await until(() => !session.running, 45000);
    await pointer.click(...pointer.center(report._button));
    check('Dismiss closes the box', !report._box);
}

// the real preferences window, which is another process
async function preferences() {
    Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
        Gio.SubprocessFlags.NONE).wait(null);
    const others = windows();
    Main.extensionManager.openExtensionPrefs(SPACES, '', {});
    await until(() => windows().length > others.length, 20000);
    await sleep(2500);
    const prefs = windows().find(w => !others.includes(w));
    // places relative to the window, measured from the screenshots
    const click = async (x, y) => {
        const r = prefs.get_frame_rect();
        await pointer.click(r.x + x, r.y + y);
        await sleep(700);
    };
    const back = () => sleep(500); // a dialog or menu fades out
    const DOTS = 554, ROW = [169, 55];
    const choose = async (row, down) => {
        await click(DOTS, ROW[0] + row * ROW[1]);
        for (let i = 0; i < down; i++)
            await press(Clutter.KEY_Down);
        if (row === 0 && !down)
            await shot('profiles-prefs-actions');
        await press(Clutter.KEY_Return);
        await sleep(800);
    };
    const all = () => session.profiles().map(p => p.name).join();
    await click(320, 23); // the Profiles tab, the middle one of three
    await shot('profiles-prefs');

    await choose(0, 0);
    await press(Clutter.KEY_Control_L, Clutter.KEY_a);
    await type('House');
    await shot('profiles-prefs-rename');
    await press(Clutter.KEY_Return);
    check('K1 preferences: rename, and the Shell knows', await until(() => all() === 'House,My layout,Work', 3000), all());
    const label = () => indicator.menu._getMenuItems().find(i => i.menu)?.menu._getMenuItems().map(i => i.label.text).join();
    check('the menu follows', await until(() => label() === 'House,My layout', 3000), label());
    await back();
    await choose(0, 1);
    check('K1 preferences: duplicate', await until(() => all() === 'House,House 2,My layout,Work', 3000), all());
    await back();
    await choose(1, 3);
    await shot('profiles-prefs-delete');
    check('K1 preferences: delete asks', all() === 'House,House 2,My layout,Work', all());
    await press(Clutter.KEY_Tab); // Cancel comes first
    await press(Clutter.KEY_Tab);
    await press(Clutter.KEY_Return);
    check('K1 preferences: delete', await until(() => all() === 'House,My layout,Work', 3000), all());
    await back();

    await click(DOTS, 396);
    await press(Clutter.KEY_Down);
    await press(Clutter.KEY_Down);
    await shot('profiles-prefs-login');
    await press(Clutter.KEY_Return);
    check('K8 preferences: pick the profile for login', await until(() => named('House').login, 3000), JSON.stringify(session.profiles()));
    await sleep(500);
    await shot('profiles-prefs-login-set');

    // a file chosen in GTK's own dialog
    session.exportTo(named('House').id, `${data}/from-elsewhere.json`);
    const count = windows().length;
    await click(530, 100);
    await until(() => windows().length > count);
    await sleep(1500);
    await type(`${data}/from-elsewhere.json`);
    await sleep(500);
    await shot('profiles-prefs-import');
    await press(Clutter.KEY_Return);
    check('K7 preferences: import', await until(() => all() === 'House,House 2,My layout,Work', 4000), all());
    await sleep(500);
    await shot('profiles-prefs-imported');
    session.remove(named('House 2')?.id);
    prefs.delete(now());
    await sleep(500);
}

async function secondLogin() {
    check('files from the first run', GLib.file_test(`${data}/spaces/profiles`, GLib.FileTest.EXISTS));
    GLib.unlink(launches);
    await begin();
    const ok = await restore(named('Work').id);
    check('K6 K8 restored after a new login, each app once', ok && ['Edit', 'Pair', 'Solo'].every(id => launched(id) === 1), `${read(launches)} ${summary()}`);
    const r = win('edit').get_frame_rect();
    check('K6 scaled to the smaller screen', r.x === 0 && r.width === 640, state());
    check('K6 screen missing: on the main one, and said so', status('Solo') === 'partial' && win('solo').get_monitor() === 0 &&
        session.entries.find(e => e.app === 'Solo').detail.startsWith('its screen is not connected'), summary());
    await shot('profiles-report-720');
    const before = state();
    await restore();
    check('K5 again: nothing changes', state() === before, `${before}\n${state()}`);
    // no workspace is free or can be added
    session.exportTo(named('Work').id, `${data}/export.json`);
    const foreign = session.importFrom(`${data}/export.json`);
    while (ws.n_workspaces < 36)
        ws.append_new_workspace(false, now());
    for (let i = 0; i < 36; i++)
        indicator._workspaces.rename(ws.get_workspace_by_index(i), `N${i}`);
    own.set_boolean('park', true);
    check('K6 at the limit of workspaces the last one is shared', await restore(foreign) && ws.n_workspaces === 36 &&
        windows().every(w => at(w) === 35) && status('Edit') === 'exact', `${ws.n_workspaces} ${state()}`);
    await toggle(SPACES, false);
    check('nothing is left behind', !session._timers.size && !Main.uiGroup.get_children().some(c => c.style_class?.includes('spaces-restore')) &&
        !Main.ctrlAltTabManager._items.some(i => i.name === 'Restored windows'));
    GLib.spawn_command_line_sync('rm -rf /tmp/spaces-test-profiles/data /tmp/spaces-test-profiles/config');
}
