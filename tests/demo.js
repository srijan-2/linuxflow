// SPDX-License-Identifier: GPL-2.0-or-later
// Pictures and films for the README, with GNOME's own apps and every module on. Not part of the suite; look at the results:
//   OUT=/tmp/demo SIZE=1920x1080 KILL=400 tests/harness/run.sh tests/demo.js
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, film, log, pointer, press, shot, sleep, SPACES, spaces, type, until} from './harness/lib.js';

const HOME = GLib.get_home_dir();
const APPS = ['org.gnome.Nautilus', 'org.gnome.TextEditor', 'org.gnome.Calculator', 'org.gnome.clocks', 'org.gnome.Calendar',
    'org.gnome.SystemMonitor'].map(id => `${id}.desktop`);
const NOTES = `Trip to the coast

- Book the train for Friday
- Ask Mira about the house
- Bring the good camera

Budget: 3 nights x 84 + 46 for the train
`;
const PICTURE = 'file:///usr/share/backgrounds/Province_of_the_south_of_france_by_orbitelambda.jpg';

const system = Shell.AppSystem.get_default();
const {KEY_Super_L: SUPER, KEY_Control_L: CTRL, KEY_Alt_L: ALT} = Clutter;
const wm = global.workspace_manager;
const at = i => wm.get_workspace_by_index(i);
const now = () => global.get_current_time();
const windowOf = id => system.lookup_app(id)?.get_windows()[0];

async function open(id, [x, y, width, height] = []) {
    system.lookup_app(id).activate();
    const drawn = await until(() => windowOf(id)?.get_frame_rect().width, 15000);
    check(`${id} opens`, drawn);
    await sleep(1200);
    if (width)
        windowOf(id).move_resize_frame(true, x, y, width, height);
    return windowOf(id);
}

export async function run() {
    // the bus starts GNOME's apps, and in a real session it has been told the display
    Gio.DBus.session.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'UpdateActivationEnvironment',
        new GLib.Variant('(a{ss})', [{WAYLAND_DISPLAY: 'spikes-0', GDK_BACKEND: 'wayland'}]), null, 0, -1, null);
    for (const name of ['Documents', 'Music', 'Pictures', 'Projects', 'Videos'])
        GLib.mkdir_with_parents(`${HOME}/${name}`, 0o700);
    GLib.file_set_contents(`${HOME}/Documents/Trip.txt`, NOTES);
    ['Letter.txt', 'Garden plan.txt', 'Recipes.txt'].forEach(f => GLib.file_set_contents(`${HOME}/Documents/${f}`, NOTES));
    const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    ['picture-uri', 'picture-uri-dark'].forEach(k => background.set_string(k, PICTURE));
    const look = env('LIGHT').length ? 'prefer-light' : 'prefer-dark';
    new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_string('color-scheme', look);
    global.settings.set_strv('favorite-apps', APPS);

    const {MODULES} = await import(Main.extensionManager.lookup(SPACES).dir.get_child('modules/index.js').get_uri());
    const ext = await spaces(...Object.keys(MODULES).filter(name => name !== 'monitors'));
    check('every module runs', !ext._modules.errors.size, [...ext._modules.errors.keys()].join());
    while (wm.n_workspaces < 4)
        wm.append_new_workspace(false, now());
    ['Home', 'Writing', 'Music', 'Later'].forEach((name, i) => ext._workspaces.rename(at(i), name));
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await sleep(3000);
    await pointer.click(960, 700);
    await shot('demo-desktop');

    const files = await open('org.gnome.Nautilus.desktop', [300, 160, 900, 600]);
    Gio.DesktopAppInfo.new('org.gnome.TextEditor.desktop')
        .launch_uris([`file://${HOME}/Documents/Trip.txt`], global.create_app_launch_context(0, -1));
    await until(() => windowOf('org.gnome.TextEditor.desktop')?.get_frame_rect().width, 15000);
    await sleep(1500);
    const editor = windowOf('org.gnome.TextEditor.desktop');
    const calculator = await open('org.gnome.Calculator.desktop', [1380, 220, 400, 560]);
    editor.move_resize_frame(true, 720, 260, 760, 560);
    editor.activate(now());
    await sleep(800);
    await shot('demo-windows');

    // the dock under the pointer
    const bar = ext._modules.get('dock')?._bar;
    if (bar) {
        const icon = bar._items.get(APPS[1]);
        await pointer.move(...pointer.center(icon), 6);
        await sleep(900);
        await shot('demo-dock');
        await pointer.move(960, 500, 6);
        await sleep(600);
    }

    // tiles
    files.activate(now());
    await sleep(300);
    await press(SUPER, Clutter.KEY_Left);
    await sleep(1000);
    await shot('demo-tiling');
    await press(Clutter.KEY_Return);
    await sleep(1200);
    await shot('demo-tiled');

    // workspaces
    calculator.change_workspace(at(1));
    (await open('org.gnome.clocks.desktop')).change_workspace(at(2));
    at(0).activate(now());
    await sleep(800);
    await film('demo-switch', async () => {
        await press(CTRL, ALT, Clutter.KEY_Right);
    }, {slow: 12, ms: 500});
    await sleep(500);
    await film('demo-back', async () => at(0).activate(now()), {slow: 12, ms: 500});
    Main.overview.show();
    await sleep(1500);
    await shot('demo-overview');
    Main.overview.hide();
    await sleep(1200);

    // the palette, quick settings, notifications
    if (ext._modules.get('command')) {
        await press(SUPER, Clutter.KEY_slash);
        await sleep(400);
        await type('cal');
        await sleep(700);
        await shot('demo-command');
        await press(Clutter.KEY_Escape);
        await sleep(400);
    }
    Main.panel.statusArea.quickSettings.menu.open();
    await sleep(900);
    await shot('demo-quick-settings');
    Main.panel.statusArea.quickSettings.menu.close();
    await sleep(500);
    log('note: look at the pictures');
}
