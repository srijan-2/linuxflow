// SPDX-License-Identifier: GPL-2.0-or-later
// Widgets' decisions that need no Shell: the grid and where each widget sits on it, what may be stored, what a user may
// type, and the numbers behind the system and calendar widgets.

export const CELL = 80; // px, one grid cell
export const GAP = 8; // px between two neighbours
export const PAD = 16; // px kept free along the edge of the screen

// sizes in cells [columns, rows]; `small` comes first and is what a new widget gets
export const KINDS = {
    clock: {title: 'Clock', sizes: {small: [3, 2]}},
    calendar: {title: 'Calendar', sizes: {small: [3, 3], medium: [4, 3]}},
    battery: {title: 'Battery', sizes: {small: [2, 1], medium: [3, 2]}},
    media: {title: 'Media', sizes: {small: [4, 2]}},
    system: {title: 'System', sizes: {small: [3, 2], medium: [4, 3]}},
    weather: {title: 'Weather', sizes: {small: [3, 2]}},
    reminders: {title: 'Reminders', sizes: {small: [3, 2], medium: [4, 3]}},
    services: {title: 'Services', sizes: {small: [3, 2], medium: [4, 3]}},
};
export const CORNERS = ['tl', 'tr', 'bl', 'br'];
export const MAX_ENTRIES = 8; // one per kind
export const MAX_UNITS = 8;
export const MAX_PORTS = 8;

// what the first start shows: Clock and Calendar, at the top left, where Ubuntu's desktop icons are not
export const DEFAULT = [
    {kind: 'clock', size: 'small', corner: 'tl', col: 0, row: 0},
    {kind: 'calendar', size: 'small', corner: 'tl', col: 0, row: 2},
];

const whole = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

// The stored layout (JSON text) as a list of entries. Empty text means "never set": the default. Anything that does
// not make sense is skipped, so broken data never stops the module and never throws.
export function parseLayout(text) {
    if (typeof text !== 'string' || !text.trim())
        return DEFAULT.map(e => ({...e}));
    let list;
    try {
        list = JSON.parse(text);
    } catch {
        return DEFAULT.map(e => ({...e}));
    }
    if (!Array.isArray(list))
        return DEFAULT.map(e => ({...e}));
    const out = [];
    for (const e of list) {
        if (out.length >= MAX_ENTRIES)
            break;
        if (!e || typeof e !== 'object' || !Object.hasOwn(KINDS, e.kind) || out.some(o => o.kind === e.kind))
            continue;
        const size = Object.hasOwn(KINDS[e.kind].sizes, e.size) ? e.size : 'small';
        if (!CORNERS.includes(e.corner) || !whole(e.col, 200) || !whole(e.row, 200))
            continue;
        out.push({kind: e.kind, size, corner: e.corner, col: e.col, row: e.row});
    }
    return out;
}

export const serialize = entries => JSON.stringify(entries.map(({kind, size, corner, col, row}) => ({kind, size, corner, col, row})));

// Cells that fit in an area of this size in px
export const grid = (width, height) => ({
    cols: Math.max(0, Math.floor((width - 2 * PAD) / CELL)),
    rows: Math.max(0, Math.floor((height - 2 * PAD) / CELL)),
});

export const sizeOf = ({kind, size}) => KINDS[kind].sizes[size] ?? KINDS[kind].sizes.small;

const overlap = (a, b) => a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;

// Where an entry wants to be, from its corner, kept on the grid
function wanted(entry, cols, rows) {
    const [w, h] = sizeOf(entry);
    const col = entry.corner.endsWith('l') ? entry.col : cols - entry.col - w;
    const row = entry.corner.startsWith('t') ? entry.row : rows - entry.row - h;
    return {col: Math.min(Math.max(col, 0), cols - w), row: Math.min(Math.max(row, 0), rows - h), w, h};
}

// The free place nearest to a wanted one, or null
function nearestFree(rect, taken, cols, rows) {
    const spots = [];
    for (let row = 0; row <= rows - rect.h; row++) {
        for (let col = 0; col <= cols - rect.w; col++)
            spots.push({col, row, d: (col - rect.col) ** 2 + (row - rect.row) ** 2});
    }
    spots.sort((a, b) => a.d - b.d || a.row - b.row || a.col - b.col);
    const spot = spots.find(s => !taken.some(t => overlap({...rect, col: s.col, row: s.row}, t)));
    return spot ? {...rect, col: spot.col, row: spot.row} : null;
}

// Cells on this screen for every entry, in order of importance: Map kind -> {col, row, w, h} from the top left, or null
// where there is no room. Stored data is never changed by this, so going back to the first resolution gives the first
// layout again.
export function resolve(entries, cols, rows) {
    const out = new Map();
    const taken = [];
    for (const entry of entries) {
        const [w, h] = sizeOf(entry);
        let rect = null;
        if (w <= cols && h <= rows) {
            const want = wanted(entry, cols, rows);
            rect = taken.some(t => overlap(want, t)) ? nearestFree(want, taken, cols, rows) : want;
        }
        out.set(entry.kind, rect);
        if (rect)
            taken.push(rect);
    }
    return out;
}

// A stored form of a rectangle: the nearest corner and the cells from it
export function anchor({col, row, w, h}, cols, rows) {
    const left = col + w / 2 <= cols / 2, top = row + h / 2 <= rows / 2;
    return {
        corner: `${top ? 't' : 'b'}${left ? 'l' : 'r'}`,
        col: left ? col : cols - col - w,
        row: top ? row : rows - row - h,
    };
}

// Moves one widget so its top left is at (col, row) if that is free, else to the free place nearest. The moved widget
// goes first: it keeps what it was given. exact: only that place (a step with the arrow keys). Returns the new list, or
// null when there is no room.
export function place(entries, kind, col, row, cols, rows, exact = false) {
    const entry = entries.find(e => e.kind === kind);
    const others = entries.filter(e => e.kind !== kind);
    const taken = [...resolve(others, cols, rows).values()].filter(Boolean);
    const [w, h] = sizeOf(entry);
    if (w > cols || h > rows)
        return null;
    const want = {col: Math.min(Math.max(col, 0), cols - w), row: Math.min(Math.max(row, 0), rows - h), w, h};
    const busy = taken.some(t => overlap(want, t));
    const rect = busy ? exact ? null : nearestFree(want, taken, cols, rows) : want;
    return rect ? [{...entry, ...anchor(rect, cols, rows)}, ...others] : null;
}

// Another size of the same widget, in the same place if it fits there, else nearby; null if it does not fit at all
export function resize(entries, kind, size, cols, rows) {
    const entry = entries.find(e => e.kind === kind);
    if (!entry || !Object.hasOwn(KINDS[kind].sizes, size))
        return null;
    const now = resolve(entries, cols, rows).get(kind);
    if (!now)
        return null;
    const next = entries.map(e => (e === entry ? {...e, size} : e));
    return place(next, kind, now.col, now.row, cols, rows);
}

// ---- what the user types in preferences ----

const UNIT = /^[A-Za-z0-9:_.\\@-]{1,200}\.(service|socket|timer|target|path)$/;
export const validUnit = name => typeof name === 'string' && UNIT.test(name);
export const validPort = port => Number.isInteger(port) && port >= 1 && port <= 65535;
export const units = list => [...new Set((Array.isArray(list) ? list : []).filter(validUnit))].slice(0, MAX_UNITS);
export const ports = list => [...new Set((Array.isArray(list) ? list : []).filter(validPort))].slice(0, MAX_PORTS);

// "8080", " 0080 " -> 8080; anything else null
export function parsePort(text) {
    return /^\s*\d{1,5}\s*$/.test(String(text)) && validPort(parseInt(text, 10)) ? parseInt(text, 10) : null;
}

// systemd's states as one word and whether it is a good one
export function unitState(active, sub) {
    if (active === 'active')
        return {text: sub === 'running' || sub === 'listening' || sub === 'waiting' ? sub : 'active', good: true};
    if (active === 'failed')
        return {text: 'failed', good: false};
    if (active === 'activating' || active === 'deactivating' || active === 'reloading')
        return {text: active, good: false};
    return {text: active || 'not loaded', good: false};
}

// ---- calendar ----

// Weeks of a month, each 7 numbers, 0 for a day of another month. weekStart: 0 is Sunday.
export function monthGrid(year, month, weekStart) {
    const first = (new Date(year, month, 1).getDay() - weekStart + 7) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const weeks = [];
    for (let i = -first; i < days; i += 7)
        weeks.push(Array.from({length: 7}, (_, k) => (i + k >= 0 && i + k < days ? i + k + 1 : 0)));
    return weeks;
}

// ---- system ----

// Share of time not idle between two readings of /proc/stat's first line; null the first time
export function cpuUsage(previous, text) {
    const line = String(text).split('\n', 1)[0].trim().split(/\s+/).slice(1).map(Number);
    if (line.length < 5 || line.some(Number.isNaN))
        return {state: previous, percent: null};
    const idle = line[3] + line[4];
    const total = line.slice(0, 8).reduce((a, b) => a + b, 0);
    const state = {idle, total};
    if (!previous || total <= previous.total)
        return {state, percent: null};
    return {state, percent: Math.round(100 * (1 - (idle - previous.idle) / (total - previous.total)))};
}

// {used, total} in bytes from /proc/meminfo, or null
export function memory(text) {
    const kb = name => Number(new RegExp(`^${name}:\\s+(\\d+)`, 'm').exec(text)?.[1]);
    const total = kb('MemTotal'), free = kb('MemAvailable');
    return total > 0 && free >= 0 && free <= total ? {used: (total - free) * 1024, total: total * 1024} : null;
}

export const gigabytes = bytes => `${(bytes / 2 ** 30).toFixed(bytes < 10 * 2 ** 30 ? 1 : 0)} GB`;

// ---- reminders ----

// Text from outside as one plain line
export const plain = (text, max = 120) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// events: [{date, end, summary}] (Dates). The ones of the day that are not over yet, all day first, then by start.
export function upcoming(events, now, max) {
    const day = d => d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;
    const mark = e => ({...e, allDay: day(e.date) && day(e.end) && e.end > e.date});
    return events.filter(e => e.end > now).map(mark)
        .sort((a, b) => (b.allDay - a.allDay) || a.date - b.date).slice(0, max);
}
