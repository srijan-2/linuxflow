// SPDX-License-Identifier: GPL-2.0-or-later
// Placement and matching for Flow. No Shell imports, so it runs under plain gjs.

// Splits the sizes, in order, into rows of about the same width once all have the same height.
function split(sizes, rows) {
    const total = sizes.reduce((sum, s) => sum + s.width / s.height, 0);
    const result = [[]];
    let sum = 0; // width of everything placed so far
    sizes.forEach((size, i) => {
        const wide = size.width / size.height;
        const end = total * result.length / rows; // where this row should stop
        if (result.at(-1).length && result.length < rows && sum + wide / 2 > end)
            result.push([]);
        result.at(-1).push(i);
        sum += wide;
    });
    return result;
}

// Fits windows of the given sizes into the area as rows of cards, as large as possible, order kept.
// A card is the window plus padding all round and a caption below. Returns the window rectangles.
export function arrange(sizes, area, {gap = 0, padding = 0, caption = 0, minWidth = 0, maxScale = 1} = {}) {
    let best = null;
    const cell = width => Math.max(width, minWidth);
    for (let rows = 1; rows <= sizes.length; rows++) {
        const lines = split(sizes, rows);
        const free = (area.height - (lines.length - 1) * gap) / lines.length - 2 * padding - caption;
        if (free <= 0)
            break;
        let covered = 0, fits = true;
        const plan = lines.map(line => {
            const room = area.width - (line.length - 1) * gap - line.length * 2 * padding;
            const scales = line.map(i => Math.min(maxScale, free / sizes[i].height));
            // cards do not get narrower than minWidth, so how much to shrink has to be searched for
            const width = k => line.reduce((sum, i, n) => sum + cell(sizes[i].width * scales[n] * k), 0);
            let shrink = 1;
            if (width(1) > room) {
                shrink = 0;
                for (let step = 0.5; step > 0.001; step /= 2)
                    shrink += width(shrink + step) <= room ? step : 0;
            }
            fits &&= shrink > 0;
            return line.map((i, n) => {
                const scale = scales[n] * shrink;
                covered += sizes[i].width * scale * sizes[i].height * scale;
                return {i, width: sizes[i].width * scale, height: sizes[i].height * scale};
            });
        });
        if (fits && (!best || covered > best.covered))
            best = {covered, plan};
    }
    if (!best) // a great many windows: rather cut names off than leave windows out
        return minWidth ? arrange(sizes, area, {gap, padding, caption, maxScale}) : [];

    const result = [];
    const heights = best.plan.map(line => Math.max(...line.map(b => b.height)) + 2 * padding + caption);
    let y = area.y + (area.height - heights.reduce((a, b) => a + b, 0) - (heights.length - 1) * gap) / 2;
    best.plan.forEach((line, row) => {
        const cells = line.map(b => cell(b.width) + 2 * padding);
        let x = area.x + (area.width - cells.reduce((a, b) => a + b, 0) - (cells.length - 1) * gap) / 2;
        line.forEach((b, n) => {
            const rowHeight = heights[row] - 2 * padding - caption;
            result[b.i] = {
                x: Math.round(x + (cells[n] - b.width) / 2),
                y: Math.round(y + padding + rowHeight - b.height), // captions of a row line up
                width: Math.round(b.width), height: Math.round(b.height), row,
            };
            x += cells[n] + gap;
        });
        y += heights[row] + gap;
    });
    return result;
}

// The card to go to from card i, one row up (-1) or down (1): the nearest by centre. Stays put at the edge.
export function vertical(rects, i, step) {
    const centre = r => r.x + r.width / 2;
    const row = rects.map((r, j) => j).filter(j => rects[j].row === rects[i].row + step);
    return row.reduce((best, j) => best < 0 ||
        Math.abs(centre(rects[j]) - centre(rects[i])) < Math.abs(centre(rects[best]) - centre(rects[i])) ? j : best, -1);
}

const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = text => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export const matches = (text, query) => plain(text).includes(plain(query));

// Positions of the workspaces a search asks for. Every term must start a word of the name;
// "workspace" (or "work…") matches all of them and makes a number mean a position.
export function findWorkspaces(names, terms) {
    const asked = terms.map(plain).filter(Boolean);
    const generic = t => t.length >= 4 && 'workspace'.startsWith(t);
    const byNumber = asked.some(generic);
    return names.map((_, i) => i).filter(i => asked.length && asked.every(t =>
        generic(t) || byNumber && t === `${i + 1}` || words(names[i]).some(w => w.startsWith(t)) ||
        plain(names[i]).startsWith(t)));
}
