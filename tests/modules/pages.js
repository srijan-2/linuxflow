// SPDX-License-Identifier: GPL-2.0-or-later
// Every page of the preferences opens and has something on it. An error in one is a JS ERROR in the log, which fails the run.
// run: SIZE=1280x960
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, openPrefs, shot, sleep, spaces, until} from '../harness/lib.js';

export async function run({windows}) {
    const ext = await spaces();
    Main.overview.hide();
    const {PAGES} = await import(ext.dir.get_child('prefs/index.js').get_uri());
    const names = Object.values(PAGES).map(p => p.title);
    const process = openPrefs(ext);
    let last = '';
    const seen = [];
    const title = () => windows()[0]?.title ?? '';
    while (await until(() => title() !== last && title().startsWith('page '), 15000)) {
        last = title();
        if (last === 'page end')
            break;
        seen.push(last.slice(5));
        await sleep(1300);
        await shot(`prefs-${seen.at(-1).toLowerCase().replace(/\W+/g, '-')}`);
    }
    check('every page opened', last === 'page end' && names.every(n => seen.includes(n)), `${seen} of ${names}`);
    windows().forEach(w => w.delete(global.get_current_time()));
    check('the window closes', await until(() => !windows().length));
    process.force_exit();
}
