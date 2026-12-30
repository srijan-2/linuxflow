// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m tests/lock.test.js
// The parts of the lock screen that need no Shell: ink and shade, where the clock may stand, reading the time.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {contrast, over} from '../src/ui/tokens.js';

const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        System.exit(1);
};
// as package.sh puts them together
const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
const temporary = Gio.File.new_for_path(GLib.dir_make_tmp('spaces-lock-XXXXXX'));
temporary.get_child('ui').make_directory(null);
for (const [from, to] of [['lock/readable.js', 'readable.js'], ['src/ui/tokens.js', 'ui/tokens.js'], ['src/ui/material.js', 'ui/material.js']])
    root.resolve_relative_path(from).copy(temporary.resolve_relative_path(to), Gio.FileCopyFlags.NONE, null, null);
const {legible, parts, patch, standing} = await import(temporary.get_child('readable.js').get_uri());

// --- ink ---
const flat = rgb => Array(200).fill(rgb);
const worst = (pixels, {ink, shade, strength}) => Math.min(...pixels.map(p => contrast(ink, over(shade, strength, p))));
const bright = ({ink}) => ink[0] > 127;
check('light ink on black, dark ink on white, no shade on either', bright(legible(flat([0, 0, 0]))) &&
    !bright(legible(flat([255, 255, 255]))) && legible(flat([0, 0, 0])).strength + legible(flat([255, 255, 255])).strength === 0);
for (const [name, pixels] of Object.entries({
    black: flat([0, 0, 0]), white: flat([255, 255, 255]), grey: flat([128, 128, 128]), blue: flat([60, 120, 220]), yellow: flat([240, 220, 40]),
    'black and white': [...flat([0, 0, 0]), ...flat([255, 255, 255])],
})) {
    for (const highContrast of [false, true]) {
        const got = worst(pixels, legible(pixels, {highContrast}));
        check(`${name}${highContrast ? ', high contrast' : ''}: ${got.toFixed(1)}:1`, got >= (highContrast ? 7 : 4.5));
    }
}
check('a picture nobody could look at is taken for the worst', worst([[0, 0, 0], [255, 255, 255]], legible(null)) >= 4.5);
check('given ink stays', legible(flat([255, 255, 255]), {ink: [240, 240, 240]}).ink[0] === 240 &&
    worst(flat([255, 255, 255]), legible(flat([255, 255, 255]), {ink: [240, 240, 240]})) >= 4.5);

// --- where the clock stands: something is in front from y = 100 down ---
const digits = [{x: 0, y: 0, width: 50, height: 90}, {x: 60, y: 0, width: 50, height: 90}];
const below = edge => ({y, height}) => Math.min(1, Math.max(0, (y + height - edge) / height));
check('stays where it is when little is hidden', standing(digits, below(70), [0, -20, 20]) === 0);
check('moves up when more than a third would be', standing(digits, below(50), [0, -20, 20]) === -20);
check('goes down to where depth shows', standing(digits, below(120), [0, -20, 20, 40, 80]) === 40);
check('goes in front when nothing helps', standing(digits, below(0), [0, -20, 20]) === null);
check('one hidden digit is enough', standing(digits, ({x}) => x ? 0.9 : 0, [0]) === null);
check('the upper half counts more', standing(digits, ({height}) => height < 90 ? 0.4 : 0.2, [0]) === null);

// --- shade ---
const {bytes, width, height} = patch(400, 200, 50, 50, [1, 2, 3], 0.5);
const alpha = (x, y) => bytes[(y * width + x) * 4 + 3];
check('shade is full inside and gone at the edge', width === 50 && height === 25 && alpha(25, 12) === 128 && alpha(0, 0) === 0 && alpha(25, 0) < 8);

// --- the time as GNOME writes it ---
const read = text => Object.values(parts(text) ?? {}).join('|');
check('24 hours', read('09\u200e∶41') === '09|41|', read('09\u200e∶41'));
check('12 hours', read(' 9∶41 PM') === '9|41|PM', read(' 9∶41 PM'));
check('half of the day first', read('오후 3:05') === '3|05|오후', read('오후 3:05'));
check('Arabic digits', read('٠٩∶٤١') === '٠٩|٤١|');
check('seconds stay with the time', read('10∶59∶32') === '10|59:32|' && read(' 9∶41∶05 PM') === '9|41:05|PM', read('10∶59∶32'));
check('not a time', parts('--') === null);

// --- the rules of docs/SECURITY.md that the source itself can show ---
const code = [];
for (const info of root.get_child('lock').enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)) {
    if (info.get_name().endsWith('.js'))
        code.push([info.get_name(), new TextDecoder().decode(root.get_child('lock').get_child(info.get_name()).load_contents(null)[1])]);
}
const forbidden = new RegExp(['_authPrompt', '_promptBox', '_userVerifier', 'PasswordEntry', 'St\\.Entry', 'key[-_]press', 'key[-_]release',
    'captured[-_]event', 'pushModal', 'stage\\.grab', 'grab_key_focus', 'set_key_focus', 'addKeybinding', 'deactivate', 'spawn', 'Subprocess',
    'eval\\(', 'Function\\(', 'Soup', 'Clipboard', 'get_title', 'get_window_actors'].join('|'));
check('there is code to look at', code.length >= 8, code.length);
for (const [name, text] of code)
    check(`${name}: no prompt, keys, grabs, unlocking, commands, clipboard or windows`, !forbidden.test(text), forbidden.exec(text)?.[0]);
const {'session-modes': modes} = JSON.parse(new TextDecoder().decode(root.resolve_relative_path('lock/metadata.json').load_contents(null)[1]));
check('runs on the lock screen only', modes.join() === 'unlock-dialog', modes);
