// SPDX-License-Identifier: GPL-2.0-or-later
// Light over the day and picture sizes. No Shell imports: also used by prepare.js in its own process and by the tests.

export const PHASES = ['dawn', 'day', 'dusk', 'night'];
const STEPS = 60; // per hour of change: too small to notice one

// Which light it is at this hour (0-24), given when morning and evening are:
// {from, to, t: 0..1 between them, wait: seconds until it changes}
export function light(hour, morning, evening) {
    const keys = [
        [evening + 1 - 24, 'night'], [morning - 1, 'night'], [morning, 'dawn'], [morning + 1, 'day'],
        [evening - 1, 'day'], [evening, 'dusk'], [evening + 1, 'night'], [morning - 1 + 24, 'night'],
    ];
    const i = keys.findIndex(([at], k) => hour >= at && hour < (keys[k + 1]?.[0] ?? Infinity));
    const [[start, from], [end, to]] = [keys[i], keys[i + 1]];
    // a hair early counts as there, or a timer that fires a moment too soon would run again and again
    const step = from === to ? 0 : Math.floor((hour - start) / (end - start) * STEPS + 0.01);
    const next = from === to ? end : start + (step + 1) / STEPS * (end - start);
    return {from, to, t: step / STEPS, wait: Math.max(1, Math.ceil((next - hour) * 3600))};
}

// The picture for a phase out of a set that may have gaps: the last one before it that is there.
export function fromSet(set, phase) {
    const at = PHASES.indexOf(phase);
    for (let i = 0; i < PHASES.length; i++) {
        const uri = set[PHASES[(at - i + PHASES.length) % PHASES.length]];
        if (uri)
            return uri;
    }
    return null;
}

// Size that just covers the screen the way GNOME's "zoom" does, never enlarged. Same as cover() in helper/cut.py.
export function cover(width, height, screenWidth, screenHeight) {
    const scale = Math.min(1, Math.max(screenWidth / width, screenHeight / height));
    return [[width, screenWidth], [height, screenHeight]].map(([v, s]) => {
        const size = Math.round(v * scale);
        return size > s ? size + (size - s) % 2 : size; // an even difference: centred on whole pixels
    });
}

// gain and gamma per channel after mixing in grey; day changes nothing
export const GRADES = {
    dawn: {colour: 0.88, gain: [1.0, 0.92, 0.92], gamma: 0.98},
    day: {colour: 1, gain: [1, 1, 1], gamma: 1},
    dusk: {colour: 0.96, gain: [0.98, 0.78, 0.66], gamma: 1.06},
    night: {colour: 0.62, gain: [0.4, 0.5, 0.66], gamma: 1.18},
};

// Changes the light in RGB(A) pixels, in place. The noise hides steps in dark skies.
export function grade(pixels, width, height, stride, channels, {colour, gain, gamma}) {
    const curves = gain.map(g => Float32Array.from({length: 256}, (_, v) => 255 * g * (v / 255) ** gamma));
    const noise = Float32Array.from({length: 4099}, () => Math.random());
    let n = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0, i = y * stride; x < width; x++, i += channels) {
            const grey = (pixels[i] * 54 + pixels[i + 1] * 183 + pixels[i + 2] * 19) / 256;
            const dither = noise[n = n === 4098 ? 0 : n + 1];
            for (let c = 0; c < 3; c++) {
                const v = grey + (pixels[i + c] - grey) * colour;
                pixels[i + c] = Math.min(255, curves[c][v & 255] + dither);
            }
        }
    }
}

// Which share of `area` no rectangle lies on, 0..1. Rectangles are {x, y, width, height}.
export function uncovered(area, rectangles) {
    const inside = rectangles.map(r => ({
        x1: Math.max(area.x, r.x), x2: Math.min(area.x + area.width, r.x + r.width),
        y1: Math.max(area.y, r.y), y2: Math.min(area.y + area.height, r.y + r.height),
    })).filter(r => r.x1 < r.x2 && r.y1 < r.y2);
    const cuts = (low, high, a, b) => [...new Set([low, high, ...inside.flatMap(r => [r[a], r[b]])])].sort((p, q) => p - q);
    const xs = cuts(area.x, area.x + area.width, 'x1', 'x2'), ys = cuts(area.y, area.y + area.height, 'y1', 'y2');
    let free = 0;
    for (let i = 1; i < xs.length; i++) {
        for (let j = 1; j < ys.length; j++) {
            if (!inside.some(r => r.x1 < xs[i] && r.x2 > xs[i - 1] && r.y1 < ys[j] && r.y2 > ys[j - 1]))
                free += (xs[i] - xs[i - 1]) * (ys[j] - ys[j - 1]);
        }
    }
    return free / (area.width * area.height);
}
