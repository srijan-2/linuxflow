// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m tests/motion.test.js
import {interpolate, resample, ribbon, shrink} from '../src/modules/motion/path.js';

const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        imports.system.exit(1);
};
const near = (a, b, by = 0.5) => Math.abs(a - b) <= by;
const steps = Array.from({length: 101}, (_, i) => i / 100);
const boxes = {
    'up into the panel': {start: 100, length: 400, middle: 900, breadth: 600, along: 32, across: 80, first: true, end: 8},
    'down into a dock': {start: 100, length: 400, middle: 900, breadth: 600, along: 1020, across: 300, first: false, end: 8},
    'a fullscreen window over the panel': {start: 0, length: 1080, middle: 960, breadth: 1920, along: 32, across: 80, first: true, end: 8},
    'a target in the middle of the window': {start: 0, length: 1080, middle: 960, breadth: 1920, along: 600, across: 80, first: false, end: 8},
};
for (const [name, box] of Object.entries(boxes)) {
    for (const shape of [ribbon, shrink]) {
        const flat = shape(0, box), gone = shape(1, box);
        if (shape === shrink || !name.startsWith('a ')) {
            check(`${name}, ${shape.name}: starts as the window`, near(flat[0].along, box.start) &&
                near(flat.at(-1).along, box.start + box.length) &&
                flat.every(r => near(r.across, box.middle) && near(r.half, box.breadth / 2) && near(r.turn, 0, 1e-6)));
        }
        check(`${name}, ${shape.name}: ends in the target`, gone.every(r =>
            near(r.across, box.across) && near(r.along, box.along, shape === shrink ? 8 : 0.5) && near(r.half, box.end / 2)));
        check(`${name}, ${shape.name}: never folds, no broken numbers`, steps.every(t => {
            const rows = shape(t, box);
            return rows.every(r => Object.values(r).every(Number.isFinite)) &&
                rows.every((r, i) => !i || r.along >= rows[i - 1].along - 1e-6);
        }));
        check(`${name}, ${shape.name}: no jumps`, steps.slice(1).every((t, i) => {
            const before = shape(steps[i], box), after = shape(t, box);
            return after.every((r, k) => Math.abs(r.along - before[k].along) < 60 && Math.abs(r.across - before[k].across) < 60);
        }));
    }
}
const even = resample(ribbon(0.5, boxes['up into the panel']), 24);
check('resampled rows are evenly spaced', even.length === 24 &&
    even.slice(1).every((r, i) => near(r.along - even[i].along, even[1].along - even[0].along, 1e-6)));
check('and keep both ends', near(even[0].part, 0) && near(even.at(-1).part, 1));
check('a collapsed ribbon can be resampled', resample(ribbon(1, boxes['down into a dock']), 24).every(r => Number.isFinite(r.half)));

check('interpolate between points', interpolate(0.25, [0, 1], [3, 4]) === 3.25);
check('at the points', interpolate(1, [0, 1, 2], [5, 6, 9]) === 6 && interpolate(2, [0, 1, 2], [5, 6, 9]) === 9);
check('in any order', interpolate(0.25, [1, 0], [4, 3]) === 3.25);
check('goes on beyond the ends', interpolate(1.5, [0, 1], [3, 4]) === 4.5 && interpolate(-1, [0, 1], [3, 4]) === 2);
check('a single point', interpolate(7, [2], [5]) === 5);
