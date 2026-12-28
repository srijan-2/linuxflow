// SPDX-License-Identifier: GPL-2.0-or-later
// Flow's placement and matching, run with plain gjs.
import System from 'system';

import {arrange, findWorkspaces, matches, vertical} from '../src/modules/flow/logic.js';

let failed = 0;
const eq = (got, want, name) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    failed += !ok;
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};
const size = (width, height) => ({width, height});
const options = {gap: 16, padding: 8, caption: 40, minWidth: 140, maxScale: 0.8};

for (const area of [{x: 24, y: 80, width: 1872, height: 940}, {x: 24, y: 60, width: 1232, height: 600}]) {
    for (const n of [1, 2, 3, 7, 12, 40]) {
        const sizes = Array.from({length: n}, (_, i) => [size(600, 400), size(1900, 1000), size(300, 900)][i % 3]);
        const rects = arrange(sizes, area, options);
        const cards = rects.map(r => {
            const width = Math.max(r.width, options.minWidth);
            return {x1: r.x + (r.width - width) / 2 - 8, x2: r.x + (r.width + width) / 2 + 8, y1: r.y - 8, y2: r.y + r.height + 48};
        });
        const name = `${n} windows on ${area.width}x${area.height}`;
        eq(rects.length === n && cards.every(c => c.y1 >= area.y - 1 && c.y2 <= area.y + area.height + 1 &&
            c.x1 >= area.x - 1 && c.x2 <= area.x + area.width + 1), true, `${name}: inside`);
        eq(cards.some((a, i) => cards.some((b, j) => i < j && a.x1 < b.x2 - 1 && b.x1 < a.x2 - 1 && a.y1 < b.y2 - 1 && b.y1 < a.y2 - 1)),
            false, `${name}: no overlap`);
        eq(rects.every((r, i) => Math.abs(r.width / r.height - sizes[i].width / sizes[i].height) < 0.1), true, `${name}: not distorted`);
    }
}
eq(arrange([], {x: 0, y: 0, width: 100, height: 100}), [], 'nothing to arrange');
eq(arrange(Array(200).fill(size(300, 900)), {x: 0, y: 0, width: 1232, height: 600}, options).length, 200, 'two hundred windows are all there');
eq(arrange([size(100, 100)], {x: 0, y: 0, width: 100, height: 10}, options), [], 'no room at all');
const one = arrange([size(600, 400)], {x: 0, y: 0, width: 1000, height: 1000}, options)[0];
eq([one.width, one.height], [480, 320], 'a single window keeps to the largest scale');

const grid = [{x: 0, width: 10, row: 0}, {x: 100, width: 10, row: 0}, {x: 90, width: 10, row: 1}];
eq([vertical(grid, 0, 1), vertical(grid, 2, -1), vertical(grid, 0, -1)], [2, 1, -1], 'up and down go to the nearest card');

const names = ['Code', 'Web and mail', 'Workspace 3', 'Música'];
eq(findWorkspaces(names, ['web']), [1], 'by name');
eq(findWorkspaces(names, ['MAIL']), [1], 'by a later word');
eq(findWorkspaces(names, ['web', 'mail']), [1], 'every term counts');
eq(findWorkspaces(names, ['ode']), [], 'not in the middle of a word');
eq(findWorkspaces(names, ['musica']), [3], 'accents do not matter');
eq(findWorkspaces(names, ['workspace', '2']), [1], '"workspace 2"');
eq(findWorkspaces(names, ['workspace', 'web']), [1], '"workspace web"');
eq(findWorkspaces(names, ['workspace']), [0, 1, 2, 3], '"workspace" lists all');
eq(findWorkspaces(names, ['2']), [], 'a number alone is not a position');
eq(findWorkspaces(names, ['wor']), [2], 'three letters are only a name');
eq(findWorkspaces(names, []), [], 'nothing asked, nothing found');
eq([matches('Café menu', 'cafe'), matches('Café', 'tea')], [true, false], 'window titles');

if (failed)
    System.exit(1);
