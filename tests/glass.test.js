// gjs -m tests/glass.test.js
import {panelInk, pickAccent} from '../src/modules/glass/colors.js';
import {panel, pictures, surfaces} from '../src/modules/glass/native.js';
import {contrast, over, parseColor, tokens} from '../src/ui/tokens.js';

const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        imports.system.exit(1);
};
// a picture whose pixels come from colour(x, y); rows are padded like GdkPixbuf's
const picture = (colour, width = 72, height = 40, channels = 3) => {
    const rowstride = width * channels + 4;
    const data = new Uint8Array(rowstride * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++)
            data.set(colour(x, y), y * rowstride + x * channels);
    }
    return {data, width, height, rowstride, channels};
};
const hue = hex => {
    const [r, g, b] = parseColor(hex);
    return Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180 / Math.PI;
};

check('black, white and grey have no accent', [0, 128, 255].every(v => pickAccent(picture(() => [v, v, v])) === null));
check('nor does a grey picture with a coloured speck',
    pickAccent(picture((x, y) => x === 3 && y < 4 ? [255, 0, 0] : [90, 92, 91])) === null);
const lamp = pickAccent(picture((x, y) => x < 8 && y < 8 ? [230, 120, 20] : [30, 32, 38]));
check('a lamp in the dark is what the picture is about', lamp && Math.abs(hue(lamp) - 28) < 8, lamp);
const red = pickAccent(picture(x => x % 2 ? [220, 10, 24] : [220, 24, 10]));
check('reds on both sides of hue 0 count together', Math.abs(hue(red)) < 8, red);
const sea = pickAccent(picture((x, y) => y < 30 ? [20, 60, 130] : [200, 180, 150], 72, 40, 4));
check('a picture with transparency works too', sea && Math.abs(hue(sea) + 142) < 12, sea);
check('a one pixel picture works', /^#[0-9a-f]{6}$/.test(pickAccent(picture(() => [10, 200, 90], 1, 1))));

const screen = {width: 1920, height: 1080, panel: 32};
for (const [name, colour] of Object.entries({
    black: () => [0, 0, 0], white: () => [255, 255, 255], 'mid grey': () => [118, 118, 118],
    stripes: x => x % 2 ? [0, 0, 0] : [255, 255, 255],
})) {
    const p = picture(colour);
    const {dark, tint} = panelInk(p, screen);
    const {base, ink} = tokens({dark});
    check(`panel text is readable over ${name}`, [0, 1].every(x => contrast(ink, over(base, tint, colour(x))) >= 4.5), `${dark} ${tint}`);
}
check('no tint where none is needed', panelInk(picture(() => [0, 0, 0]), screen).tint === 0);
check('dark ink over a white sky, whatever the preference', !panelInk(picture(() => [255, 255, 255]), screen, true).dark);
check('only the strip under the panel counts', panelInk(picture((x, y) => y < 3 ? [0, 0, 0] : [255, 255, 255]), screen).dark);
check('tall pictures are cropped as the wallpaper is',
    !panelInk(picture((x, y) => y > 20 && y < 60 ? [255, 255, 255] : [0, 0, 0], 40, 80), screen).dark);

for (const dark of [true, false]) {
    for (const highContrast of [true, false]) {
        for (const blur of [true, false]) {
            const t = tokens({dark, highContrast, blur});
            const o = tokens({dark: true, highContrast, blur});
            const files = Object.fromEntries(Object.keys(pictures(t)).map(name => [name, `/${name}.svg`]));
            const css = surfaces(t, o, files) + panel(t, o, null) + panel(t, o, {ink: t.ink, tint: t.surface}) +
                Object.values(pictures(t)).join('');
            const bad = css.match(/.*(undefined|NaN|\[object).*/)?.[0];
            check(`nothing undefined: dark ${dark}, contrast ${highContrast}, blur ${blur}`, !bad, bad);
            check('braces match', css.split('{').length === css.split('}').length);
        }
    }
}
