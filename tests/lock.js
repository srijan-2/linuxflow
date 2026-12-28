// SPDX-License-Identifier: GPL-2.0-or-later
// Spaces Lock runs only while the screen is locked, the main extension only while it is not, and the prompt is GNOME's.
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, press, shot, sleep, SPACES, spaces, until} from './harness/lib.js';

const LOCK = 'spaces-lock@antimatter-labs';
const state = uuid => Main.extensionManager.lookup(uuid)?.state;
const [ACTIVE, INACTIVE] = [1, 2];

export async function run() {
    await spaces();
    Main.overview.hide();
    await until(() => Main.extensionManager.lookup(LOCK));
    Main.extensionManager.enableExtension(LOCK);
    await sleep(1000);
    check('not running while the session is open', state(LOCK) !== ACTIVE && state(SPACES) === ACTIVE, state(LOCK));
    for (const round of [1, 2, 3]) {
        Main.screenShield.lock(true);
        check(`round ${round}: runs while locked, the main extension does not`,
            await until(() => state(LOCK) === ACTIVE && state(SPACES) === INACTIVE), `${state(LOCK)} ${state(SPACES)}`);
        await sleep(1500);
        await press(Clutter.KEY_space); // also wakes the screen
        const dialog = Main.screenShield._dialog;
        check('GNOME’s prompt comes and has the focus', await until(() => dialog._authPrompt?.contains(global.stage.get_key_focus())));
        await shot(`lock-prompt-${round}`);
        Main.screenShield.deactivate(false); // what a right password leads to
        check('and off again afterwards', await until(() => state(LOCK) !== ACTIVE && state(SPACES) === ACTIVE), `${state(LOCK)} ${state(SPACES)}`);
        await sleep(500);
    }
}
