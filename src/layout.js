// SPDX-License-Identifier: GPL-2.0-or-later
// Saved profiles: format, placement maths and matching. No Shell imports, so it runs under plain gjs.

export const MAX_WORKSPACES = 36; // Mutter's limit
export const MAX_WINDOWS = 1000;
const MAX_APPS = 50; // a stranger's profile may start
export const MAX_FILE = 1024 * 1024; // bytes an imported file may have
const MAX_NAME = 60;

// one line, no control, direction-changing or broken characters
const clean = (text, max) => [...text.replace(/[\p{Cc}\p{Cs}\u2028-\u202e\u2066-\u2069]/gu, ' ')].slice(0, max).join('').trim();
export const cleanName = text => clean(text, MAX_NAME);

// 'Work', then 'Work 2', 'Work 3', …
export function uniqueName(name, taken) {
    let result = cleanName(name) || 'Profile';
    for (let i = 2; taken.includes(result); i++)
        result = `${cleanName(name).slice(0, MAX_NAME - 4)} ${i}`;
    return result;
}

export const isUnnamed = name => !name || /^Workspace \d+$/.test(name);

// An app id is only ever looked up among the installed apps, never run or opened as a path.
const isAppId = id => /^[^./\\\p{Cc}][^/\\\p{Cc}]{0,250}\.desktop$/u.test(id);

const fail = what => {
    throw new Error(`not a Spaces profile (${what})`);
};
const isObject = v => typeof v === 'object' && v !== null && !Array.isArray(v);

// Copies the known fields one by one and drops everything else. A missing optional field gets its default,
// a field of the wrong type rejects the file. imported: also drops whatever a stranger has no say in.
function normalise(raw, imported) {
    const read = (object, key, type, fallback) => {
        const value = object[key] ?? fallback;
        return typeof value === type ? value : fail(key);
    };
    const string = (object, key, max) => clean(read(object, key, 'string', ''), max);
    // checked like the others, but not taken over
    const secret = (object, key, max) => imported ? string(object, key, max) && '' : string(object, key, max);
    const integer = (object, key, limit, fallback) => {
        const value = read(object, key, 'number', fallback);
        return Number.isInteger(value) && value >= 0 && value < limit ? value : fail(key);
    };
    const list = (key, max) => {
        if (!Array.isArray(raw[key]) || raw[key].length > max || !raw[key].every(isObject))
            fail(key);
        return raw[key];
    };

    if (!isObject(raw) || ![1, 2].includes(raw.version))
        fail('version');
    const workspaces = list('workspaces', MAX_WORKSPACES).map(w => ({
        id: secret(w, 'id', 100),
        name: string(w, 'name', 200),
    }));
    const windows = list('windows', MAX_WINDOWS).map(w => {
        if (!isObject(w.rect) || !['x', 'y', 'w', 'h'].every(k => Number.isFinite(w.rect[k]) && Math.abs(w.rect[k]) < 1000))
            fail('rect');
        const appId = string(w, 'appId', 260);
        if (imported && !isAppId(w.appId))
            fail('appId');
        if (w.monitor !== undefined && w.monitor !== null && !isObject(w.monitor))
            fail('monitor');
        return {
            appId,
            appName: string(w, 'appName', 100),
            wmClass: string(w, 'wmClass', 200),
            title: secret(w, 'title', 1000),
            workspace: integer(w, 'workspace', workspaces.length),
            rect: {x: w.rect.x, y: w.rect.y, w: w.rect.w, h: w.rect.h},
            maximized: integer(w, 'maximized', 4, 0),
            fullscreen: read(w, 'fullscreen', 'boolean', false),
            minimized: read(w, 'minimized', 'boolean', false),
            sticky: read(w, 'sticky', 'boolean', false),
            monitor: w.monitor ? {
                connector: string(w.monitor, 'connector', 100),
                vendor: string(w.monitor, 'vendor', 100),
                product: string(w.monitor, 'product', 100),
                serial: secret(w.monitor, 'serial', 100),
                primary: read(w.monitor, 'primary', 'boolean', false),
            } : null,
        };
    });
    const savedAt = read(raw, 'savedAt', 'string');
    if (imported && Number.isNaN(Date.parse(savedAt)))
        fail('savedAt');
    if (raw.extras !== undefined && !isObject(raw.extras))
        fail('extras');
    return {
        version: 2,
        name: string(raw, 'name', MAX_NAME),
        savedAt: clean(savedAt, 100),
        workspaces,
        windows,
        // other parts of Spaces own these; nobody can check a stranger's
        extras: imported ? {} : raw.extras ?? {},
    };
}

// A file of our own, format 1 (Spaces 0.1) or 2. Throws on anything restore could not safely act on.
export const parse = text => normalise(JSON.parse(text), false);

// A file from anywhere.
export function parseImport(text) {
    const profile = normalise(JSON.parse(text), true);
    if (new Set(profile.windows.map(w => w.appId)).size > MAX_APPS)
        throw new Error('too many apps');
    return profile;
}

// What leaves the machine: no titles, ids, serial numbers, or data of other parts.
export const forExport = profile => normalise({
    ...profile, windows: profile.windows.filter(w => isAppId(w.appId)),
}, true);

// Where a saved window goes: the same screen wherever it is plugged in, else the same connector, else the main one.
// screens: [{index, connector, vendor, product, serial, primary}]
export function findScreen(saved, screens) {
    const main = screens.find(s => s.primary) ?? screens[0];
    if (!saved)
        return {screen: main, missing: false};
    const same = s => saved.serial && ['vendor', 'product', 'serial'].every(k => s[k] === saved[k]);
    const found = screens.find(s => same(s) && s.connector === saved.connector) ?? screens.find(same) ??
        screens.find(s => saved.connector && s.connector === saved.connector);
    return {screen: found ?? main, missing: !found && !saved.primary};
}

// rectangles are kept as fractions of the work area, so another resolution still works
export const toFraction = (r, area) => ({
    x: (r.x - area.x) / area.width, y: (r.y - area.y) / area.height,
    w: r.width / area.width, h: r.height / area.height,
});

export function fromFraction(f, area) {
    const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
    const width = clamp(Math.round(f.w * area.width), 1, area.width);
    const height = clamp(Math.round(f.h * area.height), 1, area.height);
    return {
        x: clamp(Math.round(area.x + f.x * area.width), area.x, area.x + area.width - width),
        y: clamp(Math.round(area.y + f.y * area.height), area.y, area.y + area.height - height),
        width, height,
    };
}

// One-to-one, best score first: title, then window class, then whatever has to move least, so that restoring
// again changes nothing. saved and open are [{title, wmClass, workspace, screen, rect}] of one app;
// returns Map saved index -> open index.
export function match(saved, open) {
    const near = (a, b) => a && b
        ? 0.9 / (1 + ['x', 'y', 'w', 'h'].reduce((sum, k) => sum + Math.abs(a[k] - b[k]), 0)) : 0;
    const pairs = saved.flatMap((s, i) => open.map((o, j) => ({
        i, j, score: 8 * (!!s.title && s.title === o.title) + 4 * (s.wmClass === o.wmClass) +
            (s.workspace === o.workspace) + (s.screen === o.screen) + near(s.rect, o.rect),
    }))).sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
    const result = new Map(), taken = new Set();
    for (const {i, j} of pairs) {
        if (!result.has(i) && !taken.has(j)) {
            result.set(i, j);
            taken.add(j);
        }
    }
    return result;
}

// Where each saved workspace is now: same id, else same name, else same position if nobody named that one.
// An index of current.length or more means the workspace has to be created.
export function assign(saved, current) {
    const result = saved.map(() => -1);
    const taken = new Set();
    const claim = find => saved.forEach((s, i) => {
        const j = result[i] < 0 ? find(s, i) : -1;
        if (j >= 0 && !taken.has(j)) {
            result[i] = j;
            taken.add(j);
        }
    });
    claim(s => s.id ? current.findIndex(c => c.id === s.id) : -1);
    claim(s => s.name ? current.findIndex((c, j) => c.name === s.name && !taken.has(j)) : -1);
    claim((s, i) => i < current.length && isUnnamed(current[i].name) ? i : -1);
    let next = current.length;
    return result.map(j => j < 0 ? next++ : j);
}
