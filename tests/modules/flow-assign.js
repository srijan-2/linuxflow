// SPDX-License-Identifier: GPL-2.0-or-later
// Flow: apps that belong to a workspace (A15), from the keyboard, the window menu and the preferences.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, pointer, press, shot, sleep, SPACES, type, until} from '../harness/lib.js';
import {active, at, Client, find, go, KEY, leftovers, setup} from './flow/client.js';

export async function run() {
    const {ext, settings} = await setup();
    const toast = () => ext._modules.get('flow')._toast._box?.accessible_name;
    const rules = () => settings.get_value('assignments').deepUnpack();
    const where = title => find(title)?.get_workspace().index();
    const now = () => global.get_current_time();
    const id = i => ext._workspaces.id(i);

    // by shortcut
    const one = await new Client('One').start();
    await go(1);
    const first = await one.open('first');
    first.activate(now());
    await sleep(300);
    await press(...KEY.assign);
    check('a shortcut assigns the app to this workspace', JSON.stringify(rules()) === JSON.stringify({'test.One.desktop': id(1)}),
        JSON.stringify(rules()));
    check('and says so', toast() === 'New One windows open on Web', toast());
    await go(0);
    let shownOn = null;
    global.display.connectObject('window-created', (_, w) => w.connect('shown', () => (shownOn ??= w.get_workspace().index())), shot);
    const second = await one.open('second');
    global.display.disconnectObject(shot);
    check('a new window opens there', where('second') === 1, where('second'));
    check('before it is first shown', shownOn === 1, shownOn);
    check('and takes you along', active() === 1 && global.display.focus_window === second, `${active()} ${global.display.focus_window?.title}`);
    second.change_workspace_by_index(3, false);
    await sleep(500);
    check('moving it away afterwards is respected', where('second') === 3);

    settings.set_boolean('assign-follow', false);
    await go(0);
    await one.open('third');
    check('"stay" leaves you where you are', where('third') === 1 && active() === 0, `${where('third')} ${active()}`);
    one.tell('dialog', 'question', 'second');
    await one.shown('question');
    check('a dialog opens with its parent, not on the assigned workspace', where('question') === 3, where('question'));
    one.tell('close', 'question');

    // reordering, renaming
    ext._workspaces.move(1, 3);
    ext._workspaces.rename(at(3), 'Browser');
    await one.open('fourth');
    check('the rule follows its workspace', where('fourth') === 3, where('fourth'));

    // a layout being restored
    ext._session.running = true;
    await one.open('restored');
    ext._session.running = false;
    check('not while a layout is restored', where('restored') === 0, where('restored'));

    // others
    const other = await new Client('Other').start();
    await other.open('unassigned');
    check('other apps open where you are', where('unassigned') === 0, where('unassigned'));
    ext._settings.set_boolean('module-flow', false);
    ext._settings.set_boolean('module-flow', true);
    await sleep(300);
    check('starting the module moves nothing that is open', where('restored') === 0 && where('second') === 2,
        `${where('restored')} ${where('second')}`);

    // a deleted workspace
    ext._workspaces.remove(3);
    await sleep(300);
    await one.open('fifth');
    check('the rule of a deleted workspace sleeps', where('fifth') === 0 && Object.keys(rules()).length === 1, where('fifth'));
    ext._workspaces.create();
    ext._workspaces.rename(at(3), 'Web');
    await go(0);

    // window menu
    find('fifth').activate(now());
    await sleep(300);
    const menu = async () => {
        Main.wm._windowMenuManager.showWindowMenuForWindow(find('fifth'), Meta.WindowMenuType.WM, new Mtk.Rectangle({x: 300, y: 200, width: 1, height: 1}));
        await sleep(500);
        return Main.wm._windowMenuManager._manager.activeMenu;
    };
    let open = await menu();
    let item = open._getMenuItems().find(i => i.label?.text === 'Always Open on “Code”');
    check('the window menu offers it', !!item, open._getMenuItems().map(i => i.label?.text).join());
    await shot('flow-window-menu');
    await pointer.click(...pointer.center(item));
    await sleep(300);
    check('and does it', rules()['test.One.desktop'] === id(0), JSON.stringify(rules()));
    open = await menu();
    item = open._getMenuItems().find(i => i.label?.text === 'Always Open on “Code”');
    check('a check mark shows it', item._ornament === 2, item._ornament);
    await pointer.click(...pointer.center(item));
    await sleep(300);
    check('again takes it back', Object.keys(rules()).length === 0, JSON.stringify(rules()));

    // preferences, in the real window
    await new Client('Third').start();
    settings.set_value('assignments', new GLib.Variant('a{ss}', {
        'test.One.desktop': id(1), 'test.Other.desktop': 'deleted', 'org.missing.desktop': id(2)}));
    Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
        Gio.SubprocessFlags.NONE).wait(null);
    const before = global.display.list_all_windows().length;
    Main.extensionManager.openExtensionPrefs(SPACES, '', {});
    check('preferences open', await until(() => global.display.list_all_windows().length > before, 20000));
    await sleep(3000);
    const prefs = global.display.list_all_windows().find(w => w.get_wm_class() === 'org.gnome.Shell.Extensions');
    Main.messageTray._bannerBin?.hide(); // "… is ready" covers the clicks
    prefs.activate(now());
    await sleep(500);
    const click = async (x, y) => {
        const r = prefs.get_frame_rect();
        await pointer.click(r.x + x, r.y + y);
        await sleep(1000);
    };
    await shot('flow-prefs-0');
    await click(380, 22); // "Modules" in the header bar
    await shot('flow-prefs-1');
    await click(554, 158); // the gear of the Flow row
    await shot('flow-prefs-2');
    const wheel = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    for (let i = 0; i < 25; i++) {
        wheel.notify_discrete_scroll(GLib.get_monotonic_time(), Clutter.ScrollDirection.DOWN, Clutter.ScrollSource.WHEEL);
        await sleep(30);
    }
    await sleep(1200);
    await shot('flow-prefs-3');
    // places in the window, measured from flow-prefs-3.png
    await click(553, 415);
    check('the bin removes an assignment', !('org.missing.desktop' in rules()) && Object.keys(rules()).length === 2, JSON.stringify(rules()));
    await click(500, 470);
    await press(Clutter.KEY_Down);
    await press(Clutter.KEY_Return);
    await sleep(800);
    check('another workspace wakes a sleeping one', rules()['test.Other.desktop'] === id(0), JSON.stringify(rules()));
    await click(320, 525);
    await type('third');
    await sleep(800);
    await shot('flow-prefs-4');
    await click(320, 150);
    check('an installed app can be added', rules()['test.Third.desktop'] === id(0), JSON.stringify(rules()));
    await shot('flow-prefs-5');
    prefs.delete(now());
    await sleep(500);

    const left = await leftovers(ext, 20);
    check('20 times on and off leaves nothing', left === '', left);
}
