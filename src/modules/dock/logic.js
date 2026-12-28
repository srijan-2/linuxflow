// SPDX-License-Identifier: GPL-2.0-or-later
// The numbers of the dock. No Shell imports, so it runs under plain gjs.

// Across the bar, from its inner edge to the edge of the screen. Along it, icons have SPACE between them.
export const INNER = 8, OUTER = 10, GAP = 8;
export const PAD = 6, SPACE = 12, SEPARATOR = 14;
export const MIN_ICON = 16;
const REACH = 2.6; // slots to each side that grow with the one under the pointer

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// The largest icons, up to size, with which everything fits, also when magnified.
// shortcut: more than about 60 icons on a 1280 px screen run over the ends, make it scroll if anyone gets there
export function metrics({room, count, separators, size, zoom, unit = 1}) {
    const ends = (2 * PAD + separators * SEPARATOR) * unit;
    const slot = (room - ends) / (count + (zoom - 1) * REACH);
    const icon = clamp(2 * Math.floor((slot / unit - SPACE) / 2), MIN_ICON, size);
    return {icon, slot: (icon + SPACE) * unit, reach: REACH * (icon + SPACE) * unit, unit};
}

// The dock under a lens at the pointer. d: distance of a point from the pointer. gain: 0 none, 1 double size.
// shift is the integral of the extra scale, so neighbours make exactly the room that is needed, nothing jumps,
// and the point under the pointer stays where it is.
export function lens(d, reach, gain) {
    const x = clamp(d / reach, -1, 1);
    return {
        shift: gain * reach * (x / 2 + Math.sin(Math.PI * x) / (2 * Math.PI)),
        scale: 1 + gain * (1 + Math.cos(Math.PI * x)) / 2,
    };
}

// Centres of the parts along the dock, measured from its middle. kinds: 'icon' or 'separator'
export function centres(kinds, slot, unit = 1) {
    const widths = kinds.map(kind => kind === 'separator' ? SEPARATOR * unit : slot);
    const length = widths.reduce((a, b) => a + b, 0) + 2 * PAD * unit;
    let at = PAD * unit - length / 2;
    return {length, at: widths.map(w => (at += w) - w / 2)};
}

// Icons already there keep their place, new ones go to the end
export const keepOrder = (before, now) =>
    [...before.filter(id => now.includes(id)), ...now.filter(id => !before.includes(id))];

// What an app says about itself through com.canonical.Unity.LauncherEntry. Any program can send anything:
// what has the wrong type is left as it was.
const TYPES = {
    'count': 'nqiuxt', 'progress': 'd',
    'count-visible': 'b', 'progress-visible': 'b', 'urgent': 'b',
};

export function readEntry(before, properties) {
    const entry = {...before};
    for (const [name, types] of Object.entries(TYPES)) {
        const value = properties[name];
        if (value && types.includes(value.get_type_string()))
            entry[name] = value.unpack();
    }
    return entry;
}

export function badge(entry) {
    const count = entry?.['count-visible'] && entry.count > 0 ? entry.count : 0;
    const progress = entry?.['progress-visible'] && Number.isFinite(entry.progress) ? clamp(entry.progress, 0, 1) : null;
    return {text: count > 99 ? '99+' : count ? `${count}` : entry?.urgent ? '!' : '', urgent: !!entry?.urgent, progress};
}

export const appId = uri => /^application:\/\/([^/]+\.desktop)$/.exec(uri)?.[1] ?? null;
