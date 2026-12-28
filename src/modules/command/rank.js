// SPDX-License-Identifier: GPL-2.0-or-later
// Ranking and usage counts for the command palette. No Shell imports, so it runs under plain gjs.
// A match falls into a class (exact, prefix, word start, acronym, substring, fuzzy); the classes are far enough
// apart that how often something is used only orders what matches about equally well.

export const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const words = text => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// 0 for no match. Both arguments are already folded.
export function scoreText(q, text) {
    if (!q || !text)
        return 0;
    if (text === q)
        return 1000;
    if (text.startsWith(q))
        return 800 - Math.min(text.length - q.length, 40);
    const parts = words(text);
    const i = parts.findIndex((w, n) => n > 0 && w.startsWith(q));
    if (i > 0)
        return 600 - Math.min(i * 10, 40);
    const initials = parts.map(w => w[0]).join('');
    if (q.length > 1 && initials.startsWith(q))
        return 500 - Math.min((initials.length - q.length) * 5, 40);
    const at = text.indexOf(q);
    if (at >= 0)
        return 350 - Math.min(at, 40);
    return q.length > 1 ? fuzzy(q, text) : 0;
}

// the letters in order with gaps: better when they sit together or begin words
function fuzzy(q, text) {
    let at = -1, first = -1, run = 0, points = 0;
    for (const c of q) {
        const next = text.indexOf(c, at + 1);
        if (next < 0)
            return 0;
        if (first < 0)
            first = next;
        run = next === at + 1 ? run + 1 : 0;
        points += 1 + run + (next === 0 || !/[\p{L}\p{N}]/u.test(text[next - 1]) ? 2 : 0);
        at = next;
    }
    const span = at - first + 1;
    return span > q.length * 4 ? 0 : 100 + Math.min(points * 5, 100) - Math.min(span - q.length, 40);
}

// Every word of the query has to match; the title counts fully, other keywords a little less.
export function scoreItem(tokens, item) {
    const title = item._title ??= fold(item.title);
    const extra = item._keys ??= fold(item.keywords ?? '');
    let sum = 0;
    for (const t of tokens) {
        const s = Math.max(scoreText(t, title), extra ? scoreText(t, extra) * 0.6 : 0);
        if (!s)
            return 0;
        sum += s;
    }
    return sum / tokens.length;
}

// ---- usage: {id: [score, seconds]}, every use counts 1 and half of it is gone after HALF_LIFE

export const HALF_LIFE = 14 * 86400;
export const MAX_USAGE = 300;

const decayed = ([score, at], now) => score * 0.5 ** (Math.max(now - at, 0) / HALF_LIFE);
export const boost = (usage, id, now) => usage[id] ? 99 * (s => s / (s + 3))(decayed(usage[id], now)) : 0;

export function bump(usage, id, now) {
    usage[id] = [(usage[id] ? decayed(usage[id], now) : 0) + 1, now];
    const ids = Object.keys(usage);
    if (ids.length > MAX_USAGE) {
        ids.sort((a, b) => decayed(usage[a], now) - decayed(usage[b], now));
        ids.slice(0, ids.length - MAX_USAGE).forEach(k => delete usage[k]);
    }
}

// Items are {id, title, keywords?, destructive?, score?}; score set by the item itself skips matching.
// Best first; ties by name, then id, so the order never depends on how things arrived.
export function rank(items, query, usage = {}, now = 0) {
    const tokens = words(fold(query));
    const found = [];
    for (const item of items) {
        const match = item.score ?? scoreItem(tokens, item);
        if (!match)
            continue;
        // something that ends work or power state never wins on a loose match
        const loose = item.destructive && item.score === undefined && match < 600;
        found.push({item, score: (loose ? match - 500 : match) + boost(usage, item.id, now)});
    }
    found.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title) ||
        (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0));
    // loose destructive ones are already behind everything decent; a lone one may stay first because it asks
    return found.map(f => f.item);
}
