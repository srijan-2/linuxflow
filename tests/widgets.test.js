// gjs -m tests/widgets.test.js
import {anchor, cpuUsage, DEFAULT, grid, KINDS, memory, monthGrid, parseLayout, parsePort, place, plain, ports, resize, resolve,
    serialize, unitState, units, upcoming, validUnit} from '../src/modules/widgets/logic.js';

const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        imports.system.exit(1);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const entry = (kind, corner, col, row, size = 'small') => ({kind, size, corner, col, row});
const obj = map => JSON.stringify([...map]);

// stored layout
check('never set: Clock and Calendar only', same(parseLayout('').map(e => e.kind), ['clock', 'calendar']) && same(parseLayout(' '), DEFAULT));
check('what is stored comes back', same(parseLayout(serialize([entry('battery', 'br', 2, 1, 'medium')])), [entry('battery', 'br', 2, 1, 'medium')]));
check('nothing stored by the user is nothing', same(parseLayout('[]'), []));
check('garbage is the default, not an error', same(parseLayout('{{{'), DEFAULT) && same(parseLayout('42'), DEFAULT) && same(parseLayout('{"a":1}'), DEFAULT) && same(parseLayout(null), DEFAULT));
const broken = JSON.stringify([
    null, 5, 'x', {kind: 'nope', size: 'small', corner: 'tl', col: 0, row: 0}, entry('clock', 'zz', 0, 0), entry('clock', 'tl', -1, 0),
    entry('clock', 'tl', 1.5, 0), entry('clock', 'tl', 'a', 0), entry('clock', 'tl', 999999, 0),
    entry('clock', 'tl', 0, 0, 'huge'), entry('clock', 'tr', 0, 0), entry('battery', 'bl', 0, 0), entry('__proto__', 'tl', 0, 0),
]);
check('bad entries are skipped, a bad size is the small one, a kind once',
    same(parseLayout(broken), [entry('clock', 'tl', 0, 0), entry('battery', 'bl', 0, 0)]), JSON.stringify(parseLayout(broken)));
check('at most one entry per kind, 8 in all', parseLayout(JSON.stringify(Object.keys(KINDS).concat(Object.keys(KINDS)).map(k => entry(k, 'tl', 0, 0)))).length === Object.keys(KINDS).length);

// the grid
check('grid at 1920x1048 and 1280x688', same(grid(1920, 1048), {cols: 23, rows: 12}) && same(grid(1280, 688), {cols: 15, rows: 8}), JSON.stringify(grid(1280, 688)));
check('a tiny screen has no grid', same(grid(20, 20), {cols: 0, rows: 0}));

// where things go, and how that adapts
const layout = [entry('clock', 'tl', 0, 0), entry('calendar', 'tr', 0, 0), entry('battery', 'bl', 0, 0), entry('media', 'br', 0, 0, 'small')];
const big = resolve(layout, 23, 12), small = resolve(layout, 15, 8);
check('corners stay corners on any screen', obj(big) === JSON.stringify([['clock', {col: 0, row: 0, w: 3, h: 2}], ['calendar', {col: 20, row: 0, w: 3, h: 3}],
    ['battery', {col: 0, row: 11, w: 2, h: 1}], ['media', {col: 19, row: 10, w: 4, h: 2}]]), obj(big));
check('and on a smaller one', small.get('calendar').col === 12 && small.get('media').row === 6 && small.get('battery').row === 7, obj(small));
check('going back gives exactly the first layout', obj(resolve(layout, 23, 12)) === obj(big));
const inside = (r, cols, rows) => r.col >= 0 && r.row >= 0 && r.col + r.w <= cols && r.row + r.h <= rows;
const crowded = [entry('clock', 'tl', 0, 0), entry('calendar', 'tl', 0, 0), entry('system', 'tl', 0, 0, 'medium'), entry('media', 'tl', 0, 0)];
const shared = resolve(crowded, 15, 8);
const rects = [...shared.values()];
check('nothing outside the screen', rects.every(r => r && inside(r, 15, 8)), obj(shared));
check('nothing overlapping', rects.every((a, i) => rects.every((b, j) => i === j || a.col + a.w <= b.col || b.col + b.w <= a.col || a.row + a.h <= b.row || b.row + b.h <= a.row)), obj(shared));
check('the first one keeps its place', same(shared.get('clock'), {col: 0, row: 0, w: 3, h: 2}));
check('far out cells are pulled in', same(resolve([entry('clock', 'tl', 100, 100)], 15, 8).get('clock'), {col: 12, row: 6, w: 3, h: 2}));
check('no room at all is null, not a throw', resolve([entry('calendar', 'tl', 0, 0)], 2, 2).get('calendar') === null && resolve([entry('clock', 'tl', 0, 0)], 0, 0).get('clock') === null);
const full = [entry('clock', 'tl', 0, 0)];
check('no room left is null for the one that does not fit', resolve([entry('media', 'tl', 0, 0), entry('system', 'tl', 0, 0, 'medium')], 4, 2).get('system') === null);
check('an anchor round trip', same(anchor({col: 20, row: 0, w: 3, h: 3}, 23, 12), {corner: 'tr', col: 0, row: 0}) && same(anchor({col: 1, row: 9, w: 2, h: 1}, 23, 12), {corner: 'bl', col: 1, row: 2}));

// moving and resizing
const moved = place(layout, 'clock', 5, 3, 23, 12);
check('a move lands where asked', same(resolve(moved, 23, 12).get('clock'), {col: 5, row: 3, w: 3, h: 2}) && moved[0].kind === 'clock');
check('a move onto another widget goes to the nearest free place', (() => {
    const r = resolve(place(layout, 'clock', 20, 0, 23, 12), 23, 12).get('clock');
    return !(r.col + r.w > 20 && r.col < 23 && r.row < 3) && Math.abs(r.col - 20) <= 4;
})(), obj(resolve(place(layout, 'clock', 20, 0, 23, 12), 23, 12)));
check('a step with the arrows is exact or nothing', place(layout, 'clock', 20, 0, 23, 12, true) === null && same(resolve(place(layout, 'clock', 1, 0, 23, 12, true), 23, 12).get('clock'), {col: 1, row: 0, w: 3, h: 2}));
check('a move off the screen is pulled back', same(resolve(place(layout, 'clock', -5, -5, 23, 12), 23, 12).get('clock'), {col: 0, row: 0, w: 3, h: 2}));
check('no room to move is null', place([entry('media', 'tl', 0, 0), entry('system', 'tl', 0, 0, 'medium')], 'system', 0, 0, 4, 2) === null);
const larger = resize(layout, 'battery', 'medium', 23, 12);
check('larger stays at its corner, grows into the screen', same(resolve(larger, 23, 12).get('battery'), {col: 0, row: 10, w: 3, h: 2}), obj(resolve(larger, 23, 12)));
check('a size a kind does not have is refused', resize(layout, 'clock', 'medium', 23, 12) === null && resize(layout, 'nothing', 'small', 23, 12) === null);
check('the others stay as they were', same(larger.filter(e => e.kind !== 'battery').map(e => e.kind).sort(), ['calendar', 'clock', 'media']));

// what the user types
check('unit names', ['a.service', 'dbus-broker.service', 'foo@bar.service', 'x.timer', 'a_b.c-d.socket', 'user@1000.service', 'a.target', 'a.path'].every(validUnit));
check('bad unit names', ['', 'a', 'a.txt', '.service', 'a b.service', 'a/b.service', '../x.service', 'a.service\n', 'a;b.service', "a'.service", '$(x).service', 'a.service ', `${'a'.repeat(250)}.service`, 5, null, undefined].every(n => !validUnit(n)));
check('ports', parsePort('1') === 1 && parsePort(' 8080 ') === 8080 && parsePort('65535') === 65535 && parsePort('0080') === 80);
check('bad ports', ['0', '65536', '-1', '1.5', '', 'abc', '80 80', '1e3', '99999', '0x50', null, undefined].every(p => parsePort(p) === null));
check('lists are cleaned and capped', units(['a.service', 'a.service', 'bad', ...Array.from({length: 20}, (_, i) => `u${i}.service`)]).length === 8 &&
    same(ports([80, 80, 0, 70000, 1.5, 'x', 443]), [80, 443]) && ports(Array.from({length: 20}, (_, i) => i + 1)).length === 8 && same(units('no'), []) && same(ports(null), []));
check('unit states', unitState('active', 'running').good && !unitState('failed', 'failed').good && unitState('inactive', 'dead').text === 'inactive' && unitState(undefined).text === 'not loaded' && unitState('activating', 'start').text === 'activating');

// calendar
const march = monthGrid(2026, 2, 1); // March 2026 starts on a Sunday; weeks start on Monday
check('month: Monday first', same(march[0], [0, 0, 0, 0, 0, 0, 1]) && march.length === 6 && march.at(-1)[1] === 31, JSON.stringify(march));
check('month: Sunday first', same(monthGrid(2026, 2, 0)[0], [1, 2, 3, 4, 5, 6, 7]) && monthGrid(2026, 1, 0).length === 4 && monthGrid(2026, 1, 1).length === 5);
check('leap year', monthGrid(2028, 1, 1).flat().filter(Boolean).length === 29 && monthGrid(2026, 1, 1).flat().filter(Boolean).length === 28);

// system
const t1 = 'cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 1 1 1 1';
const t2 = 'cpu  150 0 150 900 0 0 0 0 0 0';
const first = cpuUsage(null, t1);
check('cpu: nothing the first time, then the share not idle', first.percent === null && cpuUsage(first.state, t2).percent === 50, JSON.stringify(cpuUsage(first.state, t2)));
check('cpu: garbage changes nothing', cpuUsage(first.state, 'nonsense').state === first.state && cpuUsage(first.state, '').percent === null && cpuUsage(first.state, t1).percent === null);
check('memory', same(memory('MemTotal: 1000 kB\nMemFree: 1 kB\nMemAvailable: 250 kB\n'), {used: 750 * 1024, total: 1000 * 1024}) && memory('') === null && memory('MemTotal: 5 kB\nMemAvailable: 9 kB') === null);

// reminders
const at = (h, m = 0) => new Date(2026, 5, 15, h, m);
const evs = [
    {summary: 'later', date: at(15), end: at(16)}, {summary: 'over', date: at(8), end: at(9)}, {summary: 'now', date: at(9), end: at(11)},
    {summary: 'all day', date: at(0), end: new Date(2026, 5, 16)}, {summary: 'soon', date: at(12), end: at(13)},
];
check('reminders: not over, all day first, then in time order, capped', same(upcoming(evs, at(10), 3).map(e => e.summary), ['all day', 'now', 'soon']) &&
    upcoming(evs, at(10), 9).length === 4 && upcoming(evs, at(23), 9).length === 1 && upcoming([], at(1), 3).length === 0);
check('text from outside is one plain line', plain('  <b>x</b>\n\n y\t&amp; ') === '<b>x</b> y &amp;' && plain(null) === '' && plain('a'.repeat(500)).length === 120);
print('all passed');
