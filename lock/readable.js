// SPDX-License-Identifier: GPL-2.0-or-later
// How text stays readable on a picture. No Shell imports, so it runs under plain gjs.
import {contrast, over, tokens} from './ui/tokens.js';

const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const mostly = 0.95; // of the pixels behind the text have at least the wanted contrast

// Ink for text on these pixels, and how strong a shade behind it has to be (0 = none).
// pixels: [[r, g, b], ...], or null for a picture nobody could look at. ink: given if it is not ours to choose.
// body: how much of the ink there is, for glass that lets the picture through; raised if the shade alone would be heavy.
export function legible(pixels, {ink = null, ratio = 4.5, highContrast = false, body = 1} = {}) {
    const sorted = [...pixels?.length ? pixels : [[0, 0, 0], [255, 255, 255]]].sort((a, b) => luma(a) - luma(b));
    const at = share => sorted[Math.round(share * (sorted.length - 1))];
    const goal = highContrast ? Math.max(ratio, 7) : ratio;
    const [light, dark] = [true, false].map(isLight => {
        const own = tokens({dark: isLight, highContrast});
        const color = ink ?? own.ink;
        const worst = at(isLight ? mostly : 1 - mostly);
        let strength = 0, solid = body;
        const short = () => {
            const behind = over(own.base, strength, worst);
            return contrast(over(color, solid, behind), behind) < goal;
        };
        while (strength < 0.3 && short())
            strength += 0.05;
        while (solid < 1 && short())
            solid = Math.min(1, solid + 0.05);
        while (strength < 0.95 && short())
            strength += 0.05;
        return {ink: color, shade: own.base, strength: Math.min(strength, 0.95), body: solid};
    });
    if (ink)
        return luma(ink) > 127 ? light : dark;
    return dark.strength + 0.25 < light.strength ? dark : light; // light looks better on most pictures
}

// Where the clock stands so that what is in front of it hides little enough: no digit by more than a third, nor its
// upper half, which tells digits apart, by more than a sixth. Among such places the one where the most is hidden, as
// depth shows only there, else the first. null if there is no such place; the clock is then drawn in front.
// digits: [{x, y, width, height}], hidden(box) -> 0..1, shifts: ways down in pixels, the preferred one first
export function standing(digits, hidden, shifts) {
    let best = null, most = 0;
    for (const shift of shifts) {
        const moved = digits.map(box => ({...box, y: box.y + shift}));
        const shares = moved.map(hidden);
        if (shares.some((share, i) => share > (moved[i].colon ? 0.1 : 1 / 3)) || moved.some(box => hidden({...box, height: box.height / 2}) > 1 / 6))
            continue;
        const all = shares.reduce((sum, share) => sum + share, 0) / shares.length;
        if (best === null || all > most + 0.02)
            [best, most] = [shift, all];
    }
    return best;
}

// A soft-edged patch as RGBA pixels, one for each 8x8 of the screen: full inside, gone `across` further out to the sides
// and `along` further up and down.
export function patch(width, height, across, along, [r, g, b], strength) {
    const [w, h] = [width, height].map(v => Math.max(2, Math.ceil(v / 8)));
    const bytes = new Uint8Array(w * h * 4);
    const outside = (v, size, margin) => Math.max(0, margin - v, v - (size - margin)) / margin;
    for (let y = 0, i = 0; y < h; y++) {
        const dy = outside((y + 0.5) * height / h, height, along);
        for (let x = 0; x < w; x++, i += 4) {
            const dx = outside((x + 0.5) * width / w, width, across);
            const t = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
            bytes[i] = r;
            bytes[i + 1] = g;
            bytes[i + 2] = b;
            bytes[i + 3] = Math.round(255 * strength * t * t * (3 - 2 * t));
        }
    }
    return {bytes, width: w, height: h};
}

// {hours, minutes, half} from GNOME's own text for the time, which follows its 12 or 24 hour setting and the language;
// half is AM, PM or what the language has for it. null if there are no two numbers in it.
export function parts(clock) {
    const text = clock.replace(/\p{Cf}/gu, ''); // invisible direction marks
    // seconds, when the user has them on, belong to the minutes: left over they would end up beside the date
    const [time, hours, minutes] = /(\p{Nd}+)\P{Nd}+(\p{Nd}+(?:[:∶.]\p{Nd}+)?)/u.exec(text) ?? [];
    // one colon for both: lines() joins with the plain one
    return time ? {hours, minutes: minutes.replace('∶', ':'), half: text.replace(time, '').trim()} : null;
}
