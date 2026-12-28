// gjs -m tests/tokens.test.js
import {contrast, legible, parseColor, stylesheet, tokens} from '../src/ui/tokens.js';

const check = (name, ok) => {
    print(ok ? 'ok  ' : 'FAIL', name);
    if (!ok)
        imports.system.exit(1);
};
const accents = ['#3584e4', '#000000', '#ffffff', '#ffff00', '#308280', '#e01b24', '#7f7f7f'];
const mix = (top, a, under) => top.map((v, i) => v * a + under[i] * (1 - a));

check('black on white is 21:1', Math.round(contrast([0, 0, 0], [255, 255, 255])) === 21);
for (const dark of [true, false]) {
    for (const highContrast of [true, false]) {
        // the least opaque surface that can be set, with and without blur
        const all = accents.flatMap(accent => [true, false].flatMap(blur => [0.5, 0.8, 1].map(opacity =>
            tokens({dark, highContrast, accent, opacity, blur}))));
        const label = `${dark ? 'dark' : 'light'}${highContrast ? ', high contrast' : ''}`;
        check(`${label}: text is readable over the worst wallpaper`, all.every(t => contrast(t.ink, t.worst) >= 4.5));
        check(`${label}: soft text too`, all.every(t =>
            contrast(mix(t.ink, parseFloat(t.textSoft.split(',')[3]), t.worst), t.worst) >= 4.5));
        check(`${label}: every accent stands out`, all.every(t => contrast(t.accent, t.worst) >= 3));
        check(`${label}: text on the accent is readable`, all.every(t => contrast(t.onAccent, t.accent) >= 4.5));
    }
}
check('a colour that is fine stays as it is', legible([53, 132, 228], [22, 25, 30]).join() === '53,132,228');
check('bad colours are refused', (() => {
    try {
        parseColor('red; } * { color: red');
        return false;
    } catch {
        return true;
    }
})());
check('no undefined values in the stylesheet', !/undefined|NaN/.test(stylesheet(tokens())));
