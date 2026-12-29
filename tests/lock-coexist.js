// SPDX-License-Identifier: GPL-2.0-or-later
// EXTRA=CustomizeClockOnLockScreen@pratap.fastmail.fm: that extension puts a clock of its own in the place of GNOME's.
// In either order both work, the clock is theirs, the picture ours.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, log, shot, sleep, spaces, until} from './harness/lib.js';
import {checkPrompt, dialog, FOLDER, guard, layer, LOCK, lock, lookup, scene, tell, unlock, wallpaper} from './lock-lib.js';

const [OTHER] = env('EXTRA');
const state = uuid => Main.extensionManager.lookup(uuid)?.state;
const face = () => lookup().stateObj._face;

export async function run() {
    await spaces();
    Main.overview.hide();
    const picture = scene();
    wallpaper(picture);
    tell(picture, FOLDER);
    await until(() => lookup());
    if (!Main.extensionManager.lookup(OTHER)) {
        log('skipped, not tested: the other extension is not installed');
        return;
    }
    const theirs = async name => {
        await until(() => face()?._content, 5000);
        await sleep(600);
        const clock = dialog()._clock;
        check(`${name}: both run`, state(LOCK) === 1 && state(OTHER) === 1 && !guard().closed, `${state(LOCK)} ${state(OTHER)}`);
        check(`${name}: their clock, our picture`, clock.constructor.name === 'ModifiedClock' && !clock.has_clip && clock.visible &&
            clock.get_parent() === dialog()._stack && !face()._rows.length && layer().get_children().length > 1, clock.constructor.name);
    };
    for (const order of [[OTHER, LOCK], [LOCK, OTHER]]) {
        const name = order[0] === LOCK ? 'ours first' : 'theirs first';
        [OTHER, LOCK].forEach(uuid => Main.extensionManager.disableExtension(uuid));
        await sleep(500);
        for (const uuid of order) {
            Main.extensionManager.enableExtension(uuid);
            await sleep(300);
        }
        for (let round = 1; round < 4; round++) {
            await lock();
            await theirs(`${name}, round ${round}`);
            if (round === 1)
                await shot(`lock-coexist-${name.replace(/\W/g, '-')}`);
            await checkPrompt(`${name}, round ${round}`);
            await unlock();
        }
        // Ours goes away and comes while the screen is locked. Not when theirs was started after it: GNOME then restarts
        // theirs too, which leaves the dialog without any clock by itself.
        if (order[0] === LOCK)
            continue;
        await lock();
        await theirs(`${name}, before switching`);
        Main.extensionManager.disableExtension(LOCK);
        await until(() => state(LOCK) !== 1);
        await sleep(300);
        check(`${name}: ours switched off while locked`, dialog().get_children().length === 2 && dialog()._clock?.visible, dialog().get_children().length);
        Main.extensionManager.enableExtension(LOCK);
        await theirs(`${name}: ours on again`);
        await checkPrompt(`${name}, after switching`);
        await unlock();
    }
}
