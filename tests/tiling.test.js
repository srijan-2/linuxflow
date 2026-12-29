// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling's arithmetic, and who owns GNOME's edge tiling switch.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import {
    adapt, dividers, edgeAt, fit, freeArea, moveEdge, overlaps, parse, sharing, sideOf, targetAt, TARGETS, toRect,
} from '../src/modules/tiling/geometry.js';
import {giveBack, pause, paused, takeEdgeTiling} from '../src/modules/tiling/taken.js';

let failed = 0;
const check = (name, ok, got = '') => {
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${JSON.stringify(got)}`}`);
    failed += !ok;
};
const T = TARGETS;
const quarters = ['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(n => T[n]);
// odd sizes, a dock on the left, a second screen left of and above the first one
const AREAS = [{x: 0, y: 32, width: 1920, height: 1048}, {x: 66, y: 27, width: 1301, height: 739},
    {x: -1366, y: -200, width: 1366, height: 768}, {x: 1920, y: 0, width: 2560, height: 1441}];

// pixels: each inside the area belongs to exactly one tile, or to the gap
const covered = (rects, area) => rects.reduce((sum, r) => sum + r.width * r.height, 0) === area.width * area.height;
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const pairs = list => list.flatMap((a, i) => list.slice(i + 1).map(b => [a, b]));
for (const [name, set] of [['halves', [T.left, T.right]], ['rows', [T.top, T.bottom]], ['quarters', quarters],
    ['a half and two quarters', [T.left, T['top-right'], T['bottom-right']]],
    ['thirds', [[0, 0, 1 / 3, 1], [1 / 3, 0, 2 / 3, 1], [2 / 3, 0, 1, 1]]]]) {
    check(`${name} cover every pixel once`, AREAS.every(a => {
        const rects = set.map(t => toRect(t, a));
        return covered(rects, a) && pairs(rects).every(p => apart(...p));
    }));
}
check('gaps are the same everywhere, odd ones too', AREAS.every(a => [1, 7, 8, 24].every(gap => {
    const [tl, tr, bl, br] = quarters.map(t => toRect(t, a, gap));
    return tl.x === a.x + gap && tl.y === a.y + gap && tr.x - (tl.x + tl.width) === gap && bl.y - (tl.y + tl.height) === gap &&
        tr.x + tr.width === a.x + a.width - gap && br.y + br.height === a.y + a.height - gap;
})));
check('a pixel goes to an edge and back', AREAS.every(a => [0, 7, 8].every(gap => [401, 502, 603].every(p =>
    [0, 1, 2, 3].every(side => {
        const pixel = p + (side % 2 ? a.y : a.x);
        const tile = [0, 0, 1, 1];
        tile[side] = edgeAt(pixel, side, a, gap);
        return sideOf(toRect(tile, a, gap), side) === pixel;
    })))));
check('next to the screen edge it is the screen edge', edgeAt(8, 0, AREAS[0], 8) === 0 && edgeAt(1912, 2, AREAS[0], 8) === 1);

// shared edges
const three = [T.left, T['top-right'], T['bottom-right']];
check('a long edge moves everything beside it', sharing(three, 1, 0).map(s => s.join()).sort().join(' ') === '0,2 1,0 2,0', sharing(three, 1, 0));
check('a short one leaves the other row alone', sharing(quarters, 0, 2).length === 2, sharing(quarters, 0, 2));
let tiles = moveEdge(three, 0, 2, 0.6);
check('neighbours take what is left', tiles[0][2] === 0.6 && tiles[1][0] === 0.6 && tiles[2][0] === 0.6 && three[0][2] === 0.5, tiles);
check('not below the smallest size', moveEdge(three, 0, 2, 0.9, [, [0.3, 0]])[0][2] === 0.7);
check('nor below its own', moveEdge(three, 0, 2, 0.1, [[0.25, 0]])[0][2] === 0.25);
check('if nobody can move, nothing does', moveEdge(three, 0, 2, 0.7, [[0.6, 0], [0.6, 0]])[0][2] === 0.5);

const area = AREAS[1];
tiles = three;
for (let i = 0; i < 1000; i++) { // back and forth by pixels, as a pointer would
    const pixel = area.x + 300 + (i * 37) % 700;
    tiles = moveEdge(tiles, i % 3, i % 3 ? 0 : 2, edgeAt(pixel, i % 3 ? 0 : 2, area, 7));
}
const [l, tr, br] = tiles.map(t => toRect(t, area, 7));
check('a thousand resizes do not drift', tr.x - (l.x + l.width) === 7 && br.x === tr.x && l.x === area.x + 7 &&
    tr.x + tr.width === area.x + area.width - 7, [l, tr, br]);

check('a wide window gets more room', fit([T.left], [[0.625, 0]])[0][2] === 0.625);
check('and on the right it grows to the left', fit([T.right], [[0.625, 0]])[0][0] === 0.375);
tiles = fit([T.left, T.right], [[0.625, 0], [0.2, 0]]);
check('its neighbour gives way', tiles[0][2] === 0.625 && tiles[1][0] === 0.625, tiles);
tiles = fit([T.left, T.right], [[0.7, 0], [0.4, 0]]);
check('as far as it can', Math.abs(tiles[0][2] - 0.6) < 1e-9, tiles);

// what is free
const free = (...names) => freeArea(names.map(n => T[n]))?.join();
check('beside a half', free('left') === T.right.join() && free('bottom') === T.top.join());
check('beside a quarter: the half next to it', free('top-left') === T.right.join(), free('top-left'));
check('then the last quarter', free('top-left', 'right') === T['bottom-left'].join(), free('top-left', 'right'));
check('nothing when full', freeArea(quarters) === null && freeArea([[0, 0, 0.9, 1]]) === null);
check('after resizing', freeArea([[0, 0, 0.62, 1]]).join() === '0.62,0,1,1');

check('the other half takes what is left', adapt(T.right, [[0, 0, 0.62, 1]]).join() === '0.62,0,1,1');
check('and one that replaces a tile its place', adapt(T.left, [[0, 0, 0.62, 1], [0.62, 0, 1, 1]]).join() === '0,0,0.62,1');
check('a quarter fits both ways', adapt(T['top-right'], [[0, 0, 0.4, 1], [0.4, 0.3, 1, 1]]).join() === '0.4,0,1,0.3',
    adapt(T['top-right'], [[0, 0, 0.4, 1], [0.4, 0.3, 1, 1]]));
check('nobody there: half', adapt(T.right, []).join() === T.right.join() && adapt(T.right, [[0, 0, 1, 0.5]]).join() === T.right.join());
check('one line between halves', dividers([T.left, T.right]).length === 1);
check('three lines between a half and two quarters', dividers(three).map(d => `${d.side} ${d.at} ${d.from}-${d.to}`).join('|') ===
    '2 0.5 0-1|3 0.5 0.5-1', dividers(three));
check('overlap', overlaps(T.left, T['top-left']) && !overlaps(T.left, T.right));

// where to drop
const monitor = {x: 1920, y: 0, width: 1920, height: 1080};
const work = {x: 1986, y: 32, width: 1854, height: 1048}; // a dock on the left, a panel on top
const at = (x, y, scale) => targetAt(x + 1920, y, monitor, work, scale);
for (const [x, y, name] of [[960, 540, null], [0, 540, 'left'], [80, 540, 'left'], [100, 540, null], [1919, 540, 'right'],
    [960, 0, 'maximize'], [960, 45, null], [0, 0, 'top-left'], [130, 10, 'top-left'], [1919, 100, 'top-right'],
    [10, 1000, 'bottom-left'], [1900, 1079, 'bottom-right'], [960, 1079, 'bottom'], [960, 1060, null], [2000, 540, null]])
    check(`dragged to ${x},${y}: ${name}`, at(x, y) === name, at(x, y));
check('further in at twice the scale', at(100, 540, 2) === 'left');

// from a file
const before = {x: 0.1, y: 0.1, w: 0.4, h: 0.4};
const good = {tiles: [{window: 0, edges: T.left, before}, {window: 2, edges: T.right, before}], groups: [[0, 2]]};
check('a profile comes back', JSON.stringify(parse(JSON.parse(JSON.stringify(good)), 3)) === JSON.stringify(good), parse(good, 3));
const nasty = [null, 5, 'x', [], {}, {tiles: 'x', groups: {}}, {tiles: [null, 3, {}], groups: [null, [1], ['a', {}], [0, 0]]},
    {tiles: [{window: 9, edges: T.left, before}, {window: 0, edges: [0, 0, 2, 1], before}, {window: 0, edges: [0.5, 0, 0.5, 1], before},
        {window: 0, edges: [NaN, 0, 1, 1], before}, {window: 0, edges: T.left}, {window: 0.5, edges: T.left, before},
        {window: 0, edges: T.left, before: {...before, w: '1'}}]}];
check('nonsense is dropped', nasty.every(n => JSON.stringify(parse(n, 3)) === '{"tiles":[],"groups":[]}'), nasty.map(n => parse(n, 3)));
check('one tile a window', parse({tiles: [good.tiles[0], good.tiles[0]]}, 3).tiles.length === 1);

// GNOME's switch
const own = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.spaces.tiling'});
const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
const user = () => mutter.get_user_value('edge-tiling')?.unpack() ?? null;
for (const value of [null, true, false]) {
    mutter.reset('edge-tiling');
    if (value !== null)
        mutter.set_boolean('edge-tiling', value);
    takeEdgeTiling(own);
    const off = !mutter.get_boolean('edge-tiling');
    takeEdgeTiling(own); // the Shell crashed and starts again
    giveBack(own);
    check(`edge tiling comes back as it was: ${value}`, off && user() === value && own.get_string('edge-tiling-before') === '', user());
}
mutter.set_boolean('edge-tiling', true);
giveBack(own);
check('nothing to give back, nothing touched', user() === true);
own.set_string('edge-tiling-before', 'garbage');
giveBack(own);
check('an unreadable note leaves the setting alone', user() === true && own.get_string('edge-tiling-before') === '');
takeEdgeTiling(own);
mutter.set_boolean('edge-tiling', true); // the user, in GNOME's settings, while we have it
takeEdgeTiling(own);
check('turned on meanwhile: noted, and off again', !mutter.get_boolean('edge-tiling') && own.get_string('edge-tiling-before') === 'true');
giveBack(own);
check('and given back on', user() === true);

// Tiling Assistant, once from extensions.gnome.org and once as Ubuntu runs it: without being in the list
const [hub, ubuntu] = ['tiling-assistant@leleat-on-github', 'tiling-assistant@ubuntu.com'];
const shell = new Gio.Settings({schema_id: 'org.gnome.shell'});
const lists = () => `${shell.get_strv('enabled-extensions')} | ${shell.get_strv('disabled-extensions')}`;
shell.set_strv('enabled-extensions', ['a', hub]);
shell.set_strv('disabled-extensions', ['b']);
pause(own, [hub, ubuntu]);
check('both are paused, and noted', lists() === `a | b,${hub},${ubuntu}` && paused(own).length === 2, lists());
giveBack(own); // after a crash or an uninstall: nothing but the note is left of us
check('they come back as they were', lists() === `a,${hub} | b` && !paused(own).length, lists());
pause(own, [ubuntu]);
shell.set_strv('disabled-extensions', ['b']); // the user, somewhere else
giveBack(own);
check('one that is on again stays as it is', lists() === `a,${hub} | b`, lists());
own.set_value('paused-extensions', new GLib.Variant('a{sb}', {b: true}));
giveBack(own);
check('only a tiler is ever turned on', lists() === `a,${hub} | b` && !paused(own).length, lists());

if (failed)
    System.exit(1);
