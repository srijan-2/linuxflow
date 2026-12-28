// SPDX-License-Identifier: GPL-2.0-or-later
// What a wallpaper says about colours. No Shell imports, so it runs under plain gjs.
// A picture is {data, width, height, rowstride, channels}, as GdkPixbuf gives it, already scaled down.
import {contrast, over, toHex, tokens} from '../../ui/tokens.js';

const BINS = 24;

function pixel({data, rowstride, channels}, x, y) {
    const i = y * rowstride + x * channels;
    return [data[i], data[i + 1], data[i + 2]];
}

// The colour that stands out most: much of it, and vivid. '#rrggbb', or null for a (nearly) grey picture.
export function pickAccent(picture) {
    const {width, height} = picture;
    const bins = Array.from({length: BINS}, () => ({weight: 0, sum: [0, 0, 0]}));
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const rgb = pixel(picture, x, y);
            const [r, g, b] = rgb;
            const max = Math.max(r, g, b);
            const chroma = max - Math.min(r, g, b);
            if (chroma < 32 || max < 48)
                continue; // greys and near-black have a hue, but nobody sees it
            const hue = max === r ? (g - b) / chroma + 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4;
            const weight = (chroma / 255) ** 2;
            const bin = bins[Math.floor(hue / 6 * BINS) % BINS];
            bin.weight += weight;
            rgb.forEach((v, i) => (bin.sum[i] += v * weight));
        }
    }
    // a colour on the border of two bins must not lose to a weaker one inside a single bin
    const near = i => [bins.at(i - 1), bins[i], bins[(i + 1) % BINS]];
    const total = i => near(i).reduce((sum, bin) => sum + bin.weight, 0);
    const best = bins.reduce((top, _, i) => total(i) > total(top) ? i : top, 0);
    // a speck of colour in a grey picture is not what the picture is about: at least 0.3 % fully vivid, or more but paler
    if (total(best) < width * height * 0.003)
        return null;
    return toHex(vivid([0, 1, 2].map(i => near(best).reduce((sum, bin) => sum + bin.sum[i], 0) / total(best))));
}

// Same hue, but with the strength and brightness of an accent
function vivid(rgb) {
    const max = Math.max(...rgb), min = Math.min(...rgb);
    const light = (max + min) / 510;
    const saturation = (max - min) / 255 / (1 - Math.abs(2 * light - 1));
    const l = Math.min(Math.max(light, 0.5), 0.66);
    const chroma = Math.min(Math.max(saturation, 0.55), 0.85) * (1 - Math.abs(2 * l - 1));
    return rgb.map(v => 255 * (l + chroma * ((v - min) / (max - min) - 0.5)));
}

// How to write on the clear panel: which appearance's ink, and how much of its surface has to be under it
// so that the text has 4.5:1 almost everywhere. screen: {width, height, panel} of the monitor.
export function panelInk(picture, screen, preferDark = true) {
    // the picture covers the screen, so what sticks out is cut off evenly on both sides
    const scale = Math.max(screen.width / picture.width, screen.height / picture.height);
    const [left, top] = [(picture.width - screen.width / scale) / 2, (picture.height - screen.height / scale) / 2];
    const strip = [];
    for (let y = Math.floor(top); y < Math.max(top + screen.panel / scale, Math.floor(top) + 1); y++) {
        for (let x = Math.floor(left); x < picture.width - left - 0.01; x++)
            strip.push(pixel(picture, x, y));
    }
    const choice = dark => {
        const {base, ink} = tokens({dark});
        // the few hardest pixels are left out: they are single stars or twigs
        const ratios = tint => strip.map(rgb => contrast(ink, over(base, tint, rgb))).sort((a, b) => a - b)[Math.floor(strip.length * 0.03)];
        let tint = 0;
        while (tint < 0.9 && ratios(tint) < 4.5)
            tint += 0.1;
        return {dark, tint: Math.round(tint * 10) / 10};
    };
    const [own, other] = [choice(preferDark), choice(!preferDark)];
    return other.tint < own.tint ? other : own;
}
