// SPDX-License-Identifier: GPL-2.0-or-later
// The saved layout: format, placement maths and matching. No Shell imports, so it runs under plain gjs.

const num = v => typeof v === 'number' && Number.isFinite(v);

// throws on anything restore could not safely act on
export function parse(text) {
    const layout = JSON.parse(text);
    const ok = layout?.version === 1 && typeof layout.savedAt === 'string' &&
        Array.isArray(layout.workspaces) && layout.workspaces.every(w =>
            typeof w?.id === 'string' && typeof w.name === 'string') &&
        layout.workspaces.length <= 36 &&
        Array.isArray(layout.windows) && layout.windows.every(w =>
            typeof w?.appId === 'string' && Number.isInteger(w.workspace) &&
            w.workspace >= 0 && w.workspace < layout.workspaces.length &&
            ['x', 'y', 'w', 'h'].every(k => num(w.rect?.[k])));
    if (!ok)
        throw new Error('not a Spaces layout');
    return layout;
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

// One-to-one, best score first: title, then window class, then already on the right workspace.
// saved and open are [{title, wmClass, workspace}] of one app; returns Map saved index -> open index.
export function match(saved, open) {
    const pairs = saved.flatMap((s, i) => open.map((o, j) => ({
        i, j, score: 4 * (s.title === o.title) + 2 * (s.wmClass === o.wmClass) + (s.workspace === o.workspace),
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

// Where each saved workspace is now: same id, else same name, else same position.
// An index of count or more means the workspace has to be created.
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
    claim(s => current.findIndex(c => c.id === s.id));
    claim(s => s.name ? current.findIndex((c, j) => c.name === s.name && !taken.has(j)) : -1);
    claim((s, i) => i < current.length ? i : -1);
    let next = current.length;
    return result.map(j => j < 0 ? next++ : j);
}
