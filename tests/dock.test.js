// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m tests/dock.test.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {appId, badge, centres, keepOrder, lens, metrics, MIN_ICON, PAD, readEntry} from '../src/modules/dock/logic.js';
import {giveBack, switchedOff, switchOff} from '../src/modules/dock/rivals.js';

const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        imports.system.exit(1);
};

// the lens
const reach = 150, gain = 0.6;
check('the point under the pointer stays', lens(0, reach, gain).shift === 0 && lens(0, reach, gain).scale === 1 + gain);
check('far away: full size and a constant shift', lens(400, reach, gain).scale === 1 &&
    Math.abs(lens(400, reach, gain).shift - gain * reach / 2) < 1e-9);
check('no gain, no change', lens(33, reach, 0).shift === 0 && lens(33, reach, 0).scale === 1);
let worst = Infinity, order = true;
for (const zoom of [1.2, 1.5, 2]) {
    const m = metrics({room: 1900, count: 12, separators: 0, size: 48, zoom});
    const {at} = centres(Array(12).fill('icon'), m.slot);
    for (let p = -400; p <= 400; p += 3) {
        const shown = at.map(u => ({u: u + lens(u - p, m.reach, zoom - 1).shift, half: m.icon / 2 * lens(u - p, m.reach, zoom - 1).scale}));
        for (let i = 1; i < shown.length; i++) {
            worst = Math.min(worst, shown[i].u - shown[i].half - shown[i - 1].u - shown[i - 1].half);
            order &&= shown[i].u > shown[i - 1].u;
        }
    }
}
check('magnified icons never touch', worst > 4 && order, worst);

// sizes
for (const [room, count, zoom] of [[1904, 1, 1.5], [1904, 26, 2], [1264, 26, 1.5], [1264, 40, 2], [670, 20, 2]]) {
    const m = metrics({room, count, separators: 1, size: 48, zoom});
    const {length} = centres([...Array(count).fill('icon'), 'separator'], m.slot);
    check(`${count} icons in ${room} px at ${zoom}: ${m.icon} px, fit when magnified`,
        length + (zoom - 1) * m.reach <= room && m.icon >= MIN_ICON && m.icon % 2 === 0, length);
}
const {length, at} = centres(['icon', 'separator', 'icon'], 60);
check('centres are symmetric', at[0] === -at[2] && at[1] === 0 && at[0] === PAD + 30 - length / 2, at);
check('new apps go to the end', keepOrder(['a', 'b', 'c'], ['d', 'c', 'a']).join() === 'a,c,d');

// what apps report
const v = (type, value) => new GLib.Variant(type, value);
const entry = readEntry(undefined, {'count': v('x', 7), 'count-visible': v('b', true)});
check('a count', badge(entry).text === '7');
check('wrong types change nothing', badge(readEntry(entry, {'count': v('s', '9'), 'count-visible': v('i', 0), 'urgent': v('s', 'x'), 'junk': v('b', true)})).text === '7' &&
    !badge(readEntry(entry, {'urgent': v('s', 'x')})).urgent);
check('more than 99, none, negative', badge({'count': 1e6, 'count-visible': true}).text === '99+' &&
    badge({'count': 0, 'count-visible': true}).text === '' && badge({'count': -4, 'count-visible': true}).text === '');
check('progress is limited to 0..1', badge({'progress': 7, 'progress-visible': true}).progress === 1 &&
    badge({'progress': NaN, 'progress-visible': true}).progress === null && badge(undefined).progress === null);
check('urgent without a count shows', badge({urgent: true}).text === '!');
check('app ids', appId('application://org.gnome.Nautilus.desktop') === 'org.gnome.Nautilus.desktop' &&
    appId('application://../x.desktop') === null && appId('file:///x.desktop') === null && appId('') === null);

// switching the other dock off, and back. Memory backend, so nothing real is touched
if (GLib.getenv('GSETTINGS_BACKEND') === 'memory') {
    const shell = new Gio.Settings({schema_id: 'org.gnome.shell'});
    const mine = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.spaces.dock'});
    const [ubuntu, panel] = ['ubuntu-dock@ubuntu.com', 'dash-to-panel@jderose9.github.com'];
    const state = () => JSON.stringify([shell.get_strv('enabled-extensions'), shell.get_strv('disabled-extensions')]);
    shell.set_strv('enabled-extensions', ['a@a', panel]); // Ubuntu Dock is on through the session mode only
    shell.set_strv('disabled-extensions', ['b@b']);
    const before = state();
    switchOff(mine, [ubuntu, panel]);
    check('both are off', state() === JSON.stringify([['a@a'], ['b@b', ubuntu, panel]]), state());
    giveBack(mine);
    check('and exactly as before again', state() === before && !Object.keys(switchedOff(mine)).length, state());
    switchOff(mine, [ubuntu]);
    shell.set_strv('disabled-extensions', []); // by hand
    giveBack(mine);
    check('what was turned on by hand is left alone', shell.get_strv('enabled-extensions').join() === `a@a,${panel}`, state());
}
