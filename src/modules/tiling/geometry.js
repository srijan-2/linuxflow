// SPDX-License-Identifier: GPL-2.0-or-later
// Where tiles are. A tile is its four edges [left, top, right, bottom] as fractions of the work area, and neighbours
// have the very same number for the edge they share. Pixels are made from it last, so nothing overlaps, no pixel is
// lost, and nothing drifts however often an edge moves. No Shell imports, so it runs under plain gjs.

export const TARGETS = {
    'left': [0, 0, 0.5, 1],
    'right': [0.5, 0, 1, 1],
    'top': [0, 0, 1, 0.5],
    'bottom': [0, 0.5, 1, 1],
    'top-left': [0, 0, 0.5, 0.5],
    'top-right': [0.5, 0, 1, 0.5],
    'bottom-left': [0, 0.5, 0.5, 1],
    'bottom-right': [0.5, 0.5, 1, 1],
};

const REACH = 24; // px from the side of the work area in which a dragged window finds a target
const TOP = 8; // the same from its top: title bars are up there anyway
const CORNER = 0.25; // of the height, at either end of the sides
const CORNER_X = 96; // px, at either end of the top and bottom
const SMALLEST = 0.2; // of the work area; less than that is not offered to another window
const EPS = 1e-6;

const same = (a, b) => Math.abs(a - b) < EPS;
const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
const other = side => (side + 2) % 4; // the opposite edge
const across = side => [1 - side % 2, 3 - side % 2]; // the two edges that say how long this one is

// Which target a window dragged to this point is for: a key of TARGETS, 'maximize', or null.
export function targetAt(x, y, monitor, area, scale = 1) {
    if (x < monitor.x || y < monitor.y || x >= monitor.x + monitor.width || y >= monitor.y + monitor.height)
        return null;
    const [right, bottom] = [area.x + area.width, area.y + area.height];
    const side = x < area.x + REACH * scale ? 'left' : x >= right - REACH * scale ? 'right' : '';
    const end = y < area.y + TOP * scale ? 'top' : y >= monitor.y + monitor.height - 1 || y >= bottom ? 'bottom' : '';
    if (side) {
        const near = y < area.y + area.height * CORNER ? 'top-' : y >= bottom - area.height * CORNER ? 'bottom-' : '';
        return near + side;
    }
    if (!end)
        return null;
    const corner = x < area.x + CORNER_X * scale ? '-left' : x >= right - CORNER_X * scale ? '-right' : '';
    return corner ? end + corner : end === 'top' ? 'maximize' : end;
}

// How far a window stays away from an edge: the whole gap at the screen's, half of it between two windows.
function inset(side, v, gap) {
    if (same(v, 0) || same(v, 1))
        return gap;
    return side < 2 ? Math.ceil(gap / 2) : Math.floor(gap / 2);
}

export function toRect(tile, area, gap = 0) {
    const at = side => {
        const [start, size] = side % 2 ? [area.y, area.height] : [area.x, area.width];
        return start + Math.round(tile[side] * size) + inset(side, tile[side], gap) * (side < 2 ? 1 : -1);
    };
    const [x, y] = [at(0), at(1)];
    return {x, y, width: at(2) - x, height: at(3) - y};
}

export const sideOf = (rect, side) => [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height][side];

// The edge of a tile whose window ends at this pixel: toRect() the other way round
export function edgeAt(pixel, side, area, gap = 0) {
    const [start, size] = side % 2 ? [area.y, area.height] : [area.x, area.width];
    const v = (pixel - start - (side < 2 ? Math.ceil(gap / 2) : -Math.floor(gap / 2))) / size;
    const near = (gap + 1) / size; // the screen's own edge has the whole gap
    return v <= near ? 0 : v >= 1 - near ? 1 : v;
}

const overlap = (a, b, [from, to]) => Math.min(a[to], b[to]) - Math.max(a[from], b[from]) > EPS;
export const overlaps = (a, b) => overlap(a, b, [0, 2]) && overlap(a, b, [1, 3]);

// Everything that moves with one side of tile i: [[tile, side], …], itself first. Windows on the other side of the
// edge come along, and so does whatever shares the edge with those.
export function sharing(tiles, i, side) {
    const found = [[i, side]];
    for (const [j, s] of found) {
        tiles.forEach((tile, k) => {
            if (same(tile[other(s)], tiles[j][s]) && overlap(tile, tiles[j], across(s)) &&
                !found.some(([n, t]) => n === k && t === other(s)))
                found.push([k, other(s)]);
        });
    }
    return found;
}

// Moves one side of tile i to v as far as everybody's smallest size allows. limits: [[width, height], …] as fractions.
// Returns new tiles.
export function moveEdge(tiles, i, side, v, limits = []) {
    const moving = sharing(tiles, i, side);
    let [min, max] = [0, 1];
    for (const [j, s] of moving) {
        const smallest = limits[j]?.[s % 2] ?? 0;
        if (s < 2)
            max = Math.min(max, tiles[j][other(s)] - smallest);
        else
            min = Math.max(min, tiles[j][other(s)] + smallest);
    }
    const result = tiles.map(tile => [...tile]);
    if (min <= max + EPS)
        moving.forEach(([j, s]) => (result[j][s] = clamp(v, min, max)));
    return result;
}

// Makes room for windows that cannot get as small as their tile, as far as their neighbours can give it.
export function fit(tiles, limits) {
    let result = tiles;
    tiles.forEach((_, i) => {
        for (const axis of [0, 1]) {
            const need = limits[i]?.[axis] ?? 0;
            for (const side of [axis + 2, axis]) {
                const tile = result[i];
                if (tile[axis + 2] - tile[axis] < need - EPS && !same(tile[side], side < 2 ? 0 : 1)) {
                    const v = side < 2 ? tile[axis + 2] - need : tile[axis] + need;
                    // it may have to do with less than it needs, the others may not
                    result = moveEdge(result, i, side, clamp(v, 0, 1), limits.map((l, j) => j === i ? null : l));
                }
            }
        }
    });
    return result;
}

// The largest rectangle no tile is in, or null. Of two equal ones the taller, then the first.
export function freeArea(tiles) {
    const cuts = axis => [...new Set([0, 1, ...tiles.flatMap(t => [t[axis], t[axis + 2]])])].sort((a, b) => a - b);
    const [xs, ys] = [cuts(0), cuts(1)];
    const size = t => (t[2] - t[0]) * (t[3] - t[1]);
    let best = null;
    for (const left of xs) {
        for (const top of ys) {
            for (const right of xs.filter(x => x - left >= SMALLEST)) {
                for (const bottom of ys.filter(y => y - top >= SMALLEST)) {
                    const area = [left, top, right, bottom];
                    const better = !best || size(area) > size(best) + EPS ||
                        same(size(area), size(best)) && bottom - top > best[3] - best[1] + EPS;
                    if (better && !tiles.some(t => overlaps(t, area)))
                        best = area;
                }
            }
        }
    }
    return best;
}

// A target next to tiles that are not halves any more: it takes what they leave, and the place of one of them exactly.
export function adapt(target, tiles) {
    const result = [...target];
    for (const side of [0, 1, 2, 3].filter(s => target[s] === 0.5)) {
        const facing = tiles.filter(t => same(t[side], side < 2 ? 0 : 1) && overlap(t, target, across(side)))
            .map(t => t[other(side)]).filter(v => v >= SMALLEST && v <= 1 - SMALLEST);
        if (facing.length)
            result[side] = side < 2 ? Math.max(...facing) : Math.min(...facing);
    }
    return result;
}

// The lines between tiles: [{tile, side, at, from, to}], each once, with the side of one tile that moves it.
export function dividers(tiles) {
    const seen = new Set();
    const result = [];
    tiles.forEach((tile, i) => {
        for (const side of [2, 3]) {
            const moving = sharing(tiles, i, side);
            if (moving.length < 2 || seen.has(`${i} ${side}`))
                continue;
            moving.forEach(([j, s]) => seen.add(`${j} ${s}`));
            const [a, b] = across(side);
            result.push({
                tile: i, side, at: tile[side],
                from: Math.min(...moving.map(([j]) => tiles[j][a])), to: Math.max(...moving.map(([j]) => tiles[j][b])),
            });
        }
    });
    return result;
}

// What a profile says about tiles and groups. It may come from anywhere, so nothing is believed.
// count: how many windows there are. -> {tiles: [{window, edges, before}], groups: [[window, …], …]}
export function parse(data, count) {
    const list = v => Array.isArray(v) ? v.slice(0, count) : [];
    const fraction = v => typeof v === 'number' && v >= 0 && v <= 1;
    const index = v => Number.isInteger(v) && v >= 0 && v < count;
    const used = new Set();
    const tiles = list(data?.tiles).filter(t => {
        const e = t?.edges, b = t?.before;
        const ok = index(t?.window) && !used.has(t.window) && Array.isArray(e) && e.length === 4 && e.every(fraction) &&
            e[2] - e[0] > 0.05 && e[3] - e[1] > 0.05 && [b?.x, b?.y, b?.w, b?.h].every(fraction) && b.w > 0 && b.h > 0;
        if (ok)
            used.add(t.window);
        return ok;
    }).map(({window, edges, before: {x, y, w, h}}) => ({window, edges, before: {x, y, w, h}}));
    const grouped = new Set();
    const groups = list(data?.groups).map(g => list(g).filter(w => {
        const ok = index(w) && !grouped.has(w);
        grouped.add(w);
        return ok;
    })).filter(g => g.length > 1);
    return {tiles, groups};
}
