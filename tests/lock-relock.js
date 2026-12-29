// SPDX-License-Identifier: GPL-2.0-or-later
// Unlocked, locked again and with other monitors, all in the middle of GNOME's animations: always one clock.
// GNOME itself then complains about its DBusProxy and UnlockDialog being "already disposed", without Spaces Lock too.
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, press, sleep, spaces, until} from './harness/lib.js';
import {checkPrompt, clockShown, dialog, enable, FOLDER, guard, scene, tell, unlock, wallpaper} from './lock-lib.js';

export async function run() {
    await spaces();
    Main.overview.hide();
    const picture = scene();
    wallpaper(picture);
    tell(picture, FOLDER);
    await enable();
    for (const wait of [0, 30, 100, 200, 400, 700]) {
        Main.screenShield.lock(true);
        await sleep(wait);
        Main.layoutManager.emit('monitors-changed'); // ours starts anew, and GNOME makes its background anew
        await sleep(wait / 2);
        Main.screenShield.deactivate(false);
        await sleep(200);
        Main.screenShield.lock(true);
        await until(() => Main.screenShield.active);
        await press(Clutter.KEY_Shift_L);
        check(`locked again after ${wait} ms: one clock`, await until(clockShown, 5000) && !guard().closed &&
            dialog().get_children().length === 3, dialog().get_children().length);
        await checkPrompt(`after ${wait} ms`);
        await unlock();
    }
}
