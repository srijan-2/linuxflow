// SPDX-License-Identifier: GPL-2.0-or-later
// The Depth page in the preferences: opens, shows what is set, in dark, light, high contrast and with large text.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, pointer, shot, sleep, spaces, until} from '../harness/lib.js';

export async function run({windows}) {
    Main.overview.hide();
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const contrast = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
    iface.set_string('color-scheme', 'prefer-dark');
    const ext = await spaces('depth');
    const {MODULES} = await import(ext.dir.get_child('modules/index.js').get_uri());
    const settings = ext.getSettings('org.gnome.shell.extensions.spaces.depth');
    while (ext._workspaces.count < 3)
        ext._workspaces.create();
    const [first, second] = [0, 1].map(i => ext._workspaces.id(i));
    const shared = 'file:///usr/share/backgrounds';
    settings.set_value('wallpapers', new GLib.Variant('a{ss}', {
        [first]: `${shared}/Little_numbat_boy_by_azskalt.png`, [second]: 'file:///gone/away.jpg'}));
    settings.set_string('light', 'pictures');
    settings.set_value('light-pictures', new GLib.Variant('a{ss}', {day: `${shared}/Clouds_by_Tibor_Mokanszki.jpg`}));

    // the preferences service is started over D-Bus and must be told where the test display is
    Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
        Gio.SubprocessFlags.NONE).wait(null);
    const started = GLib.get_monotonic_time();
    Main.extensionManager.openExtensionPrefs(ext.uuid, '', {});
    check('preferences open', await until(() => windows().length === 1, 40000));
    log('after', Math.round((GLib.get_monotonic_time() - started) / 1000), 'ms');
    const [prefs] = windows();
    await sleep(2500);
    prefs.move_resize_frame(true, 560, 40, 800, 1000);
    await sleep(800);
    const {x, y, width} = prefs.get_frame_rect();
    await pointer.move(x + 100, y + 25, 10); // a new device needs a moment
    await sleep(500);
    await pointer.click(x + width - 275, y + 25); // the last tab
    await sleep(1000);
    await shot('depth-prefs-modules');
    await pointer.click(x + width - 145, y + 151 + 55 * Object.keys(MODULES).indexOf('depth')); // the button of the module's row
    await sleep(2500);
    await shot('depth-prefs');
    iface.set_string('color-scheme', 'default');
    await sleep(1200);
    await shot('depth-prefs-light');
    contrast.set_boolean('high-contrast', true);
    await sleep(1200);
    await shot('depth-prefs-contrast');
    contrast.reset('high-contrast');
    iface.set_double('text-scaling-factor', 1.5);
    await sleep(1200);
    await shot('depth-prefs-large');
    iface.reset('text-scaling-factor');
    iface.set_string('color-scheme', 'prefer-dark');
    await sleep(800);
    settings.set_string('light', 'off'); // fewer rows, so the wallpapers per workspace come into view
    await sleep(1000);
    await shot('depth-prefs-workspaces');
}
