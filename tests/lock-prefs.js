// SPDX-License-Identifier: GPL-2.0-or-later
// SIZE=1280x960: the switch "Lock screen" in the preferences asks GNOME to turn the extension on and off, and follows it.
// With EXTRA=CustomizeClockOnLockScreen@pratap.fastmail.fm its page says that the clock is left to that one.
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, pointer, shot, sleep, spaces, until} from './harness/lib.js';
import {LOCK} from './lock-lib.js';

export async function run({windows}) {
    const shell = new Gio.Settings({schema_id: 'org.gnome.shell'});
    const listed = () => shell.get_strv('enabled-extensions').includes(LOCK);
    const ext = await spaces();
    Main.overview.hide();
    for (const uuid of env('EXTRA'))
        Main.extensionManager.enableExtension(uuid);
    // the preferences service is started over D-Bus and must be told where the test display is
    Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
        Gio.SubprocessFlags.NONE).wait(null);
    Main.extensionManager.openExtensionPrefs(ext.uuid, '', {});
    check('preferences open', await until(() => windows().length === 1, 40000));
    const [prefs] = windows();
    await sleep(2500);
    prefs.move_resize_frame(true, 280, 40, 720, 900);
    await sleep(800);
    const {x, y} = prefs.get_frame_rect();
    await pointer.move(x + 100, y + 25, 10); // a new device needs a moment
    await sleep(500);
    await pointer.click(x + 483, y + 23); // Modules
    await sleep(1500);
    check('off at first', !listed());
    const {MODULES} = await import(ext.dir.get_child('modules/index.js').get_uri());
    const row = y + 174 + 55 * Object.keys(MODULES).length; // below the list of modules
    const toggle = [x + 559, row];
    await pointer.click(...toggle);
    check('the switch turns it on', await until(listed, 3000));
    await sleep(800);
    await shot('lock-prefs-on');
    Main.extensionManager.disableExtension(LOCK);
    await sleep(1000);
    await shot('lock-prefs-followed');
    await pointer.click(...toggle);
    check('the switch followed when it was turned off elsewhere', await until(listed, 3000));
    await sleep(800);
    await pointer.click(...toggle);
    check('and turns it off', await until(() => !listed(), 3000));
    await sleep(500);
    await pointer.click(x + 606, row);
    await sleep(1500);
    await shot('lock-prefs-page');
    windows().forEach(w => w.delete(global.get_current_time()));
    await until(() => !windows().length);
}
