// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m prepare.js PICTURE WIDTHxHEIGHT FOLDER NAME...
// Writes NAME.png into FOLDER: "day" is the picture no larger than the screen needs, "dawn", "dusk" and "night" the
// same in another light, "day-small" and so on small ones. A process of its own, so that the Shell never waits for it.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {cover, grade, GRADES} from './maths.js';

const LIMIT = 400 * 2 ** 20; // bytes in all folders together
const MAX_PIXELS = 120e6;
const SMALL = 384;

const [picture, screen, folder, ...names] = System.programArgs;
const [screenWidth, screenHeight] = screen.split('x').map(Number);
const [format, width, height] = GdkPixbuf.Pixbuf.get_file_info(picture);
if (!format || width * height > MAX_PIXELS) {
    print('not a usable picture');
    System.exit(1);
}
let day = GdkPixbuf.Pixbuf.new_from_file(picture).apply_embedded_orientation();
if (day.has_alpha) { // on black, as GNOME shows it
    const opaque = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, day.width, day.height);
    opaque.fill(0x000000ff);
    day.composite(opaque, 0, 0, day.width, day.height, 0, 0, 1, 1, GdkPixbuf.InterpType.NEAREST, 255);
    day = opaque;
}
const [w, h] = cover(day.width, day.height, screenWidth, screenHeight);
if (day.width !== w || day.height !== h)
    day = day.scale_simple(w, h, GdkPixbuf.InterpType.BILINEAR);

GLib.mkdir_with_parents(folder, 0o700);
for (const name of names) {
    const [phase, small] = name.split('-');
    const from = small ? day.scale_simple(SMALL, Math.max(1, Math.round(SMALL * h / w)), GdkPixbuf.InterpType.BILINEAR) : day;
    const pixels = Uint8Array.from(from.get_pixels());
    if (phase !== 'day')
        grade(pixels, from.width, from.height, from.rowstride, from.n_channels, GRADES[phase]);
    GdkPixbuf.Pixbuf.new_from_bytes(pixels, GdkPixbuf.Colorspace.RGB, false, 8, from.width, from.height, from.rowstride)
        .savev(`${folder}/.${name}`, 'png', ['compression'], ['3']);
    GLib.rename(`${folder}/.${name}`, `${folder}/${name}.png`); // whole or not there
}

// oldest use first, until everything fits
const each = file => [...file.enumerate_children('standard::*,time::modified', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)]
    .map(info => ({info, file: file.get_child(info.get_name())}));
const own = Gio.File.new_for_path(folder);
let total = 0;
for (const {file} of each(own.get_parent()).sort((a, b) =>
    b.info.get_modification_date_time().compare(a.info.get_modification_date_time()))) {
    const files = each(file);
    total += files.reduce((sum, f) => sum + f.info.get_size(), 0);
    if (total > LIMIT && !file.equal(own)) {
        files.forEach(f => f.file.delete(null));
        file.delete(null);
    }
}
