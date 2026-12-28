// SPDX-License-Identifier: GPL-2.0-or-later
// Monitors: slow-motion pictures of the switches, to be looked at. The monitor that is not switched must stand still.
// The last one is GNOME by itself, for comparison.
// run: SIZE=1280x720,1280x720
import Gio from 'gi://Gio';

import {check, film, shot, sleep, until} from '../harness/lib.js';
import {at, find, go} from './flow/client.js';
import {furnish, moveNext, mutter, next, now, ONLY, over, previous, setup, titles} from './monitors/setup.js';

export async function run() {
    const {ext, module} = await setup();
    await until(() => module()?.on);
    const client = await furnish();
    const slowly = {slow: 60, ms: 100};
    await over(1);
    await film('monitors-second', next, slowly);
    await sleep(300);
    await over(0);
    await film('monitors-main', next, slowly);
    await sleep(300);
    await go(0);
    module().switchTo(1, at(0));
    find('1a').activate(now());
    await sleep(500);
    await film('monitors-take-along', moveNext, slowly);
    await sleep(300);
    check('it arrived', titles(1).endsWith('1a'), titles(1));
    await over(1);
    const look = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    for (const scheme of ['light', 'dark']) {
        look.set_string('color-scheme', `prefer-${scheme}`);
        await sleep(600);
        await (scheme === 'light' ? previous : next)();
        await sleep(150); // the slide is over, the dots are still there
        await shot(`monitors-dots-${scheme}`);
        await sleep(500);
    }
    look.reset('color-scheme');
    ext._settings.set_boolean('module-monitors', false);
    mutter.set_boolean(ONLY, false);
    await sleep(300);
    await over(0);
    await film('monitors-stock', next, slowly);
    client.quit();
}
