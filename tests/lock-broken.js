// SPDX-License-Identifier: GPL-2.0-or-later
// Spaces Lock cannot even be loaded (a damaged file, another GNOME): GNOME's lock screen is as without it.
// Provokes a JS ERROR in the log on purpose.
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, sleep, spaces, until} from './harness/lib.js';
import {checkPrompt, checkStock, enable, lock, lookup, unlock} from './lock-lib.js';

export async function run() {
    await spaces();
    Main.overview.hide();
    await until(() => lookup());
    GLib.file_set_contents(lookup().dir.get_child('face.js').get_path(), 'import nothing from "./nowhere.js"; }');
    await enable();
    for (const round of [1, 2]) {
        await lock();
        await sleep(1000);
        check(`round ${round}: it does not run`, lookup().state !== 1, lookup().state);
        checkStock(`round ${round}`);
        await checkPrompt(`round ${round}`);
        await unlock();
    }
}
