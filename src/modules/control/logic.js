// SPDX-License-Identifier: GPL-2.0-or-later
// Control's decisions that need no Shell: times, battery wording, notification groups, history, device order.

const MORNING = 7; // hour that "until tomorrow morning" ends at

// When a focus of this length ends, in ms since 1970; 0 means until it is turned off
export function focusEnd(length, now = new Date()) {
    const at = now.getTime();
    if (length === '25min')
        return at + 25 * 60000;
    if (length === '1h')
        return at + 60 * 60000;
    if (length !== 'morning')
        return 0;
    const next = new Date(now);
    next.setHours(MORNING, 0, 0, 0);
    if (next.getTime() <= at)
        next.setDate(next.getDate() + 1);
    return next.getTime();
}

export function duration(seconds) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    const [h, m] = [Math.floor(minutes / 60), minutes % 60];
    return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

// UPower's numbers as two lines of text. Time 0 means UPower does not know yet.
const CHARGING = 1, DISCHARGING = 2, EMPTY = 3, FULL = 4, WAITING_TO_CHARGE = 5, WAITING_TO_DRAIN = 6;
export function batteryText({state, timeToEmpty, timeToFull, energyRate, energyFull, energyFullDesign}) {
    let title = 'Calculating time left…';
    if (state === CHARGING && timeToFull > 0)
        title = `${duration(timeToFull)} to full`;
    else if (state === CHARGING)
        title = 'Charging';
    else if (state === DISCHARGING && timeToEmpty > 0)
        title = `${duration(timeToEmpty)} left`;
    else if (state === FULL)
        title = 'Fully charged';
    else if (state === EMPTY)
        title = 'Empty';
    else if (state === WAITING_TO_CHARGE || state === WAITING_TO_DRAIN)
        title = 'Not charging';
    const parts = [];
    if (energyRate > 0.05 && (state === CHARGING || state === DISCHARGING))
        parts.push(`${energyRate.toFixed(1)} W`); // the title says which way
    if (energyFull > 0 && energyFullDesign > 0)
        parts.push(`Health ${Math.min(100, Math.round(100 * energyFull / energyFullDesign))} %`);
    return {title, subtitle: parts.join(' · ')};
}

// items: [{source, urgent}] in the order GNOME keeps them. Returns the order to show:
// [{item: index, hidden}] and, in front of a group of two or more, {header: source, count, open}.
// Urgent ones come first and are never grouped or hidden. `open` is a Set of sources shown in full.
export function plan(items, open = new Set()) {
    const out = [];
    const groups = new Map();
    items.forEach((it, item) => {
        if (it.urgent)
            out.push({item, hidden: false});
        else if (groups.has(it.source))
            groups.get(it.source).push(item);
        else
            groups.set(it.source, [item]);
    });
    for (const [source, list] of groups) {
        const full = open.has(source);
        if (list.length > 1)
            out.push({header: source, count: list.length, open: full});
        list.forEach((item, i) => out.push({item, hidden: list.length > 1 && !full && i > 0}));
    }
    return out;
}

// Dismissed notifications, newest first, only as many as asked for
export class History {
    constructor(max = 50) {
        this._max = max;
        this.entries = [];
    }

    add(entry) {
        this.entries.unshift(entry);
        this.entries.length = Math.min(this.entries.length, this._max);
    }

    remove(entry) {
        this.entries = this.entries.filter(e => e !== entry);
    }

    clear() {
        this.entries = [];
    }
}

// devices: [{active}] in menu order. The one after the active one, wrapping; -1 when there is nothing to switch to.
export function nextDevice(devices) {
    if (devices.length < 2)
        return -1;
    return (devices.findIndex(d => d.active) + 1) % devices.length;
}

// Pictures on disk, and https ones: Spotify names no other, and GNOME's own date menu fetches the same address anyway.
export function artFile(url) {
    return typeof url === 'string' && /^(file:\/\/\/|https:\/\/)/.test(url) && url.length < 4096 ? url : null;
}
