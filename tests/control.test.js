// gjs -m tests/control.test.js
import {artFile, batteryText, duration, focusEnd, History, nextDevice, plan} from '../src/modules/control/logic.js';

const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        imports.system.exit(1);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// focus end times
const at = (h, m = 0, day = 15) => new Date(2026, 5, day, h, m, 0, 0);
check('manual never ends', focusEnd('manual', at(10)) === 0 && focusEnd('nonsense', at(10)) === 0);
check('25 minutes', focusEnd('25min', at(10)) - at(10).getTime() === 25 * 60000);
check('1 hour', focusEnd('1h', at(10)) - at(10).getTime() === 3600000);
check('morning after 7 is the next day', new Date(focusEnd('morning', at(22))).getDate() === 16 && new Date(focusEnd('morning', at(22))).getHours() === 7);
check('morning at 2 is the same day', new Date(focusEnd('morning', at(2))).getDate() === 15);
check('morning at exactly 7 is the next day', new Date(focusEnd('morning', at(7))).getDate() === 16);
check('morning over the end of a month', new Date(focusEnd('morning', new Date(2026, 5, 30, 23))).getMonth() === 6);

// battery wording
check('durations', duration(30) === '1 min' && duration(2700) === '45 min' && duration(9000) === '2 h 30 min' && duration(7200) === '2 h');
const base = {state: 2, timeToEmpty: 9000, timeToFull: 0, energyRate: 9.5, energyFull: 50, energyFullDesign: 60};
check('discharging', same(batteryText(base), {title: '2 h 30 min left', subtitle: '9.5 W · Health 83 %'}), JSON.stringify(batteryText(base)));
check('charging', batteryText({...base, state: 1, timeToFull: 3600}).title === '1 h to full');
check('charging with no estimate yet', batteryText({...base, state: 1}).title === 'Charging');
check('no estimate yet', batteryText({...base, timeToEmpty: 0}).title === 'Calculating time left…');
check('full has no power', same(batteryText({...base, state: 4}), {title: 'Fully charged', subtitle: 'Health 83 %'}));
check('no health without design capacity', !batteryText({...base, energyFullDesign: 0}).subtitle.includes('Health'));
check('health stops at 100', batteryText({...base, energyFull: 70}).subtitle.endsWith('Health 100 %'));
check('missing values do not give NaN', !/NaN|undefined/.test(JSON.stringify(batteryText({state: 2}))));

// groups
const a = {}, b = {}, c = {};
const order = plan([{source: a}, {source: b}, {source: a}, {source: c, urgent: true}, {source: a}]);
check('urgent first, then groups in order of their newest', same(order, [
    {item: 3, hidden: false}, {header: a, count: 3, open: false},
    {item: 0, hidden: false}, {item: 2, hidden: true}, {item: 4, hidden: true}, {item: 1, hidden: false}]), JSON.stringify(order));
check('open groups show everything', plan([{source: a}, {source: a}], new Set([a])).every(e => !e.hidden));
check('a single message has no header and is never hidden', same(plan([{source: a}]), [{item: 0, hidden: false}]));
check('urgent ones of one app are not grouped', plan([{source: a, urgent: true}, {source: a, urgent: true}]).every(e => !e.header && !e.hidden));
check('empty', plan([]).length === 0);

// history
const h = new History(3);
['1', '2', '3', '4'].forEach(t => h.add({t}));
check('history keeps the newest few', same(h.entries.map(e => e.t), ['4', '3', '2']));
h.remove(h.entries[0]);
check('one can be removed', h.entries.length === 2);
h.clear();
check('and all', h.entries.length === 0);

// devices
check('next device wraps', nextDevice([{active: false}, {active: false}, {active: true}]) === 0);
check('next device', nextDevice([{active: true}, {active: false}]) === 1);
check('nothing to switch to', nextDevice([{active: true}]) === -1 && nextDevice([]) === -1);
check('none active starts at the first', nextDevice([{}, {}]) === 0);

// artwork
check('files are shown', artFile('file:///home/x/a.png') === 'file:///home/x/a.png');
check('https covers are shown, as GNOME shows them', artFile('https://example.org/a.png') === 'https://example.org/a.png');
check('other network addresses are not', artFile('http://x/y') === null && artFile('ftp://x/y') === null);
check('odd values are not', artFile(undefined) === null && artFile(5) === null && artFile('file:/x') === null && artFile('file:///' + 'a'.repeat(5000)) === null);
