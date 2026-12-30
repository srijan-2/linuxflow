// SPDX-License-Identifier: GPL-2.0-or-later
// The look of Spaces as numbers, and the stylesheet made from them. No Shell imports, so it runs under plain gjs.
// St has no CSS variables, so colours that depend on the accent or appearance are written out here.

import {DEFAULTS, LIMIT} from './material.js';

export const RADIUS = {s: 8, m: 12, l: 18, xl: 26};
export const SPACE = {xs: 4, s: 8, m: 12, l: 16, xl: 24};

export function parseColor(hex) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!m)
        throw new Error(`not a colour: ${hex}`);
    return m.slice(1).map(v => parseInt(v, 16));
}

export const toHex = rgb => `#${rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export const rgba = ([r, g, b], a) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a})`;
export const over = (top, alpha, under) => top.map((v, i) => v * alpha + under[i] * (1 - alpha));

// WCAG 2 contrast ratio
export function contrast(a, b) {
    const light = rgb => rgb.map(v => v / 255)
        .map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

// moves a colour towards white or black until it stands out enough from the surface
export function legible(color, surface, ratio = 3) {
    const goal = contrast([255, 255, 255], surface) > contrast([0, 0, 0], surface) ? 255 : 0;
    let result = color;
    for (let i = 0; i < 20 && contrast(result, surface) < ratio; i++)
        result = result.map(v => v + (goal - v) * 0.12);
    return result.map(Math.round);
}

// What the frosted fallback (backdrop.js) does to the picture behind a surface: contrast is squeezed into the
// 70 % nearest the surface's own brightness, so white paper under dark glass stays readable at any opacity.
export const GLASS = {range: 0.7, saturation: 1.5};

// opacity: how solid surfaces are, 0.5 to 1. High contrast ignores it.
// blur: whether a backdrop is there. Without one surfaces are more solid, because sharp shapes disturb reading more.
export function tokens({dark = true, highContrast = false, accent = '#3584e4', opacity = 0.8, blur = false, material = DEFAULTS} = {}) {
    const base = dark ? [22, 25, 30] : [247, 248, 250];
    const ink = highContrast ? dark ? [255, 255, 255] : [0, 0, 0] : dark ? [244, 246, 248] : [20, 23, 27];
    const wanted = highContrast ? 1 : Math.min(Math.max(opacity, 0.5), 1);
    const alpha = blur ? wanted : 1 - (1 - wanted) * 0.4;
    const glass = blur && wanted < 1;
    // the surface at its worst: over a wallpaper of the opposite brightness
    const range = glass ? GLASS.range : 1;
    const optical = glass && material.optical && !highContrast;
    const worst = optical ? LIMIT[dark ? 'dark' : 'light'] : over(base, alpha, Array(3).fill(255 * (dark ? range : 1 - range)));
    const lume = legible(parseColor(accent), worst);
    let soft = 0.86;
    while (soft < 1 && contrast(over(ink, soft, worst), worst) < 4.5)
        soft = Math.min(soft + 0.02, 1);
    return {
        dark, highContrast, base, ink, alpha, worst, accent: lume, blur: glass, optical, material,
        accentHover: over(ink, 0.12, lume),
        // one of these two always reaches 4.5:1; a softer black would not
        onAccent: contrast([255, 255, 255], lume) >= contrast([0, 0, 0], lume) ? [255, 255, 255] : [0, 0, 0],
        surface: rgba(base, alpha),
        solid: rgba(base, Math.max(alpha, 0.94)),
        text: rgba(ink, 1),
        textSoft: rgba(ink, highContrast ? 1 : soft),
        textOff: rgba(ink, highContrast ? 0.7 : 0.45),
        fill: rgba(ink, 0.08),
        fillHover: rgba(ink, 0.15),
        fillPressed: rgba(ink, 0.22),
        card: dark ? rgba(ink, 0.07) : 'rgba(255, 255, 255, 0.5)', // a sheet lying on the surface
        cardHover: dark ? rgba(ink, 0.13) : 'rgba(255, 255, 255, 0.8)',
        hairline: rgba(ink, highContrast ? 0.9 : 0.16),
        shadow: dark ? 0.42 : 0.24,
    };
}

// a surface with optical glass behind it: the shader paints tint, edge and shadow
export const CLEAR = 'background-color: transparent; border-color: transparent; box-shadow: none;';

export function stylesheet(t) {
    const accent = rgba(t.accent, 1);
    const edge = t.highContrast ? t.hairline : 'transparent';
    const elevation = (y, blur, k = 1) => `0 ${y}px ${blur}px rgba(0, 0, 0, ${(t.shadow * k).toFixed(2)})`;
    return `/* written by Spaces (src/ui/tokens.js), do not edit */
.sp-surface { background-color: ${t.surface}; border: 1px solid ${t.hairline}; border-radius: ${RADIUS.l}px; color: ${t.text}; box-shadow: ${elevation(8, 28)}; }
.sp-surface-raised { background-color: ${t.surface}; border: 1px solid ${t.hairline}; border-radius: ${RADIUS.xl}px; color: ${t.text}; box-shadow: ${elevation(18, 60, 1.2)}; }
.sp-surface-low { background-color: ${t.solid}; border: 1px solid ${t.hairline}; border-radius: ${RADIUS.m}px; color: ${t.text}; box-shadow: ${elevation(2, 8, 0.8)}; }
${t.optical ? `.sp-surface.sp-glassed, .sp-surface-raised.sp-glassed, .sp-surface-low.sp-glassed { ${CLEAR} }` : ''}
.sp-title { font-weight: 700; font-size: 1.15em; color: ${t.text}; }
.sp-text { color: ${t.text}; }
.sp-soft { color: ${t.textSoft}; }
.sp-small { font-size: 0.85em; color: ${t.textSoft}; }
.sp-display { font-weight: 300; font-size: 3.4em; color: ${t.text}; }
.sp-lume { background-color: ${accent}; border-radius: 2px; }
.sp-accent { color: ${accent}; }
.sp-card { background-color: ${t.card}; border: 1px solid ${edge}; border-radius: ${RADIUS.m}px; padding: ${SPACE.m}px; color: ${t.text}; }
.sp-separator { background-color: ${t.hairline}; height: 1px; }
.sp-button { background-color: ${t.fill}; border: 1px solid ${edge}; border-radius: ${RADIUS.m}px; padding: ${SPACE.s}px ${SPACE.m}px; color: ${t.text}; transition-duration: 120ms; }
.sp-button:hover { background-color: ${t.fillHover}; }
.sp-button:active { background-color: ${t.fillPressed}; }
.sp-button:checked { background-color: ${accent}; color: ${rgba(t.onAccent, 1)}; }
.sp-button:checked:hover { background-color: ${rgba(t.accentHover, 1)}; }
.sp-button:focus { border-color: ${accent}; box-shadow: inset 0 0 0 1px ${accent}; }
.sp-button:checked:focus { border-color: ${t.text}; box-shadow: inset 0 0 0 1px ${t.text}; }
.sp-button:insensitive { background-color: transparent; color: ${t.textOff}; }
.sp-row { border-radius: ${RADIUS.m}px; padding: ${SPACE.s}px ${SPACE.m}px; spacing: ${SPACE.m}px; color: ${t.text}; transition-duration: 80ms; }
.sp-row:hover { background-color: ${t.fill}; }
.sp-row:selected { background-color: ${t.fillHover}; box-shadow: inset 0 0 0 1px ${t.highContrast ? accent : t.hairline}; }
.sp-row:focus { background-color: ${t.fill}; box-shadow: inset 0 0 0 2px ${accent}; }
.sp-row:active { background-color: ${t.fillPressed}; }
.sp-row:insensitive { color: ${t.textOff}; }
.sp-entry { background-color: ${t.fill}; border: 1px solid ${t.hairline}; border-radius: ${RADIUS.m}px; padding: ${SPACE.s}px ${SPACE.m}px; color: ${t.text}; caret-color: ${accent}; selection-background-color: ${accent}; selected-color: ${rgba(t.onAccent, 1)}; }
.sp-entry:focus { border-color: ${accent}; box-shadow: inset 0 0 0 1px ${accent} !important; }
.sp-entry:insensitive { color: ${t.textOff}; }
.sp-entry StLabel.hint-text { color: ${t.textSoft}; }
.sp-chip { background-color: ${t.fill}; border: 1px solid ${edge}; border-radius: ${RADIUS.s}px; padding: 1px 7px; font-size: 0.85em; color: ${t.textSoft}; }
.sp-badge { background-color: ${accent}; color: ${rgba(t.onAccent, 1)}; border-radius: 99px; padding: 1px 6px; font-size: 0.75em; font-weight: 700; }
`;
}
