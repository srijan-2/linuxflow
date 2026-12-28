// SPDX-License-Identifier: GPL-2.0-or-later
// The shape of a window on its way into (or out of) its place. Plain maths, no Shell.
//
// A window is cut into rows across its way. Every row travels on its own, the ones nearest the target
// first, so the window is drawn out into a ribbon that bends into the target and ends there as a short bar.
// "along" is the direction the window leaves in, "across" the other one.

const ROWS = 32;
const LAG = 0.7; // how much later the last row leaves than the first, in travel times
export const clamp = x => Math.min(Math.max(x, 0), 1);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
// leaves at once, arrives gently
const travel = t => lerp(t, smooth(t), 0.6);

// t: 0 the window as it is, 1 all of it in the target.
// box: start and length of the window along, middle and breadth across; along, across: the target;
//      first: does the first row lead; end: length of the bar it ends as
// Returns rows of {part: 0 to 1 in the window, along, across: its middle, half: its width, turn: slope, way: 0 to 1}.
export function ribbon(t, {start, length, middle, breadth, along, across, first, end}) {
    const rows = [];
    for (let i = 0; i <= ROWS; i++) {
        const part = i / ROWS;
        const way = travel(clamp(t * (1 + LAG) - LAG * (first ? part : 1 - part)));
        rows.push({
            part, way,
            along: lerp(start + length * part, along, way),
            // sideways later than forwards: that is the bend
            across: lerp(middle, across, smooth(way)),
            half: lerp(breadth, end, smooth(clamp(way * 1.25))) / 2,
        });
    }
    // a target inside the window would fold it
    if (first)
        rows.reduceRight((next, row) => (row.along = Math.min(row.along, next.along), row));
    else
        rows.reduce((last, row) => (row.along = Math.max(row.along, last.along), row));
    rows.forEach((row, i) => {
        // square to the ribbon's direction here, but a wide row stays level or the ribbon would cross itself
        const [a, b] = [rows[Math.max(i - 1, 0)], rows[Math.min(i + 1, ROWS)]];
        const angle = Math.atan((b.across - a.across) / Math.max(b.along - a.along, 1)) * smooth(row.way);
        row.turn = -Math.tan(angle);
        row.half *= Math.cos(angle);
    });
    return rows;
}

// The plain one: the whole window shrinks straight into the target.
export function shrink(t, {start, length, middle, breadth, along, across, end}) {
    const way = travel(t);
    const scale = lerp(1, end / breadth, way);
    return [0, 1].map(part => ({
        part, way,
        along: lerp(start + length / 2, along, way) + (part - 0.5) * length * scale,
        across: lerp(middle, across, way),
        half: breadth * scale / 2,
        turn: 0,
    }));
}

// The rows at count even steps along, which is how the shader looks them up.
export function resample(rows, count) {
    const from = rows[0].along, to = rows.at(-1).along;
    const even = [];
    for (let j = 0, i = 1; j < count; j++) {
        const along = lerp(from, to, j / (count - 1));
        while (i < rows.length - 1 && rows[i].along < along)
            i++;
        const [a, b] = [rows[i - 1], rows[i]];
        const t = b.along > a.along ? clamp((along - a.along) / (b.along - a.along)) : 0;
        even.push(Object.fromEntries(Object.keys(a).map(key => [key, lerp(a[key], b[key], t)])));
    }
    return even;
}

// The value at x of the line through the points (from[i], to[i]).
export function interpolate(x, from, to) {
    const points = from.map((f, i) => [f, to[i]]).sort((a, b) => a[0] - b[0]);
    const next = points.findIndex(p => p[0] >= x);
    const i = next < 0 ? points.length - 1 : Math.max(next, 1);
    const [a, b] = [points[i - 1] ?? points[i], points[i]];
    return a[0] === b[0] ? a[1] : lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]));
}
