// SPDX-License-Identifier: GPL-2.0-or-later
// The lock screen for the README, of the nested Shell. Not part of the suite; look at the result:
//   OUT=/tmp/demo tests/harness/run.sh tests/demo-lock.js
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, shot, sleep, spaces, until} from './harness/lib.js';
import {clockShown, enable, lock, player, tell, unlock, wallpaper} from './lock-lib.js';

const PICTURE = '/usr/share/backgrounds/Province_of_the_south_of_france_by_orbitelambda.jpg';

export async function run() {
    await spaces();
    Main.overview.hide();
    wallpaper(PICTURE);
    tell(PICTURE);
    const music = player('Evening Walk', 'The Quiet Hours');
    await enable();
    await lock();
    check('the clock is there', await until(clockShown, 8000));
    await sleep(2000);
    await shot('demo-lock');
    await unlock();
    music.stop();
}
