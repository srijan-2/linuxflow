// SPDX-License-Identifier: GPL-2.0-or-later
// What the desktop looked like when the screen was locked, left by the Depth module (docs/DEPTH.md). Everything read
// here is checked first: a file that is not what it should be counts as not there.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GDesktopEnums from 'gi://GDesktopEnums';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Backdrop} from './modules/depth/backdrop.js';
import {DEPTH_CACHE} from './modules/depth/paths.js';

const MAX_JSON = 64 << 10, MAX_BYTES = 200 << 20, MAX_PIXELS = 120e6; // the same limits as when the files are made
const MAX_SIDE = 2880; // of what is in front, as in cut.py
const MAIN = 'spaces@antimatter-labs';
const {ZOOM} = GDesktopEnums.BackgroundStyle;

Gio._promisify(Gio.File.prototype, 'query_info_async', 'query_info_finish');
Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_async', 'new_from_stream_finish');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_at_scale_async', 'new_from_stream_finish');
Gio._promisify(GdkPixbuf.Pixbuf, 'get_file_info_async', 'get_file_info_finish');

function need(condition) {
    if (!condition)
        throw new Error('not usable');
}

// The file if it is a regular one of a sensible size, never a pipe or a device that could block
export async function regular(path, limit, cancellable, flags = Gio.FileQueryInfoFlags.NONE) {
    need(typeof path === 'string' && path.startsWith('/') && path.length < 4096);
    const file = Gio.File.new_for_path(path);
    const info = await file.query_info_async('standard::type,standard::size', flags, GLib.PRIORITY_DEFAULT, cancellable);
    need(info.get_file_type() === Gio.FileType.REGULAR && info.get_size() > 0 && info.get_size() <= limit);
    return file;
}

export async function picture(path, cancellable, flags, side = Infinity) {
    const file = await regular(path, MAX_BYTES, cancellable, flags);
    const [format, width, height] = await GdkPixbuf.Pixbuf.get_file_info_async(path, cancellable);
    need(format && width * height <= MAX_PIXELS && Math.max(width, height) <= side);
    return file;
}

export async function json(path, cancellable) {
    const file = await regular(path, MAX_JSON, cancellable, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS);
    const [bytes] = await file.load_contents_async(cancellable);
    const data = JSON.parse(new TextDecoder().decode(bytes));
    need(data?.version === 1);
    return data;
}

// {files, blend, folder, everywhere} or null: then GNOME's own wallpaper is the right one.
export async function current(cancellable) {
    if (!global.settings.get_strv('enabled-extensions').includes(MAIN))
        return null; // whatever is there is old
    try {
        const {files, blend, depth, picture: original} = await json(`${DEPTH_CACHE}/current.json`, cancellable);
        need(Array.isArray(files) && files.length === 2 && blend >= 0 && blend <= 1);
        await Promise.all([...new Set(files)].map(file => picture(file, cancellable)));
        // It says what the primary monitor shows. The others show the same, unless they have no workspaces and so
        // keep GNOME's wallpaper while the primary has another.
        const everywhere = original === gnomePicture() ||
            !new Gio.Settings({schema_id: 'org.gnome.mutter'}).get_boolean('workspaces-only-on-primary');
        return {files, blend, folder: depth, everywhere};
    } catch {
        cancellable.set_error_if_cancelled();
        return null;
    }
}

// Path of GNOME's wallpaper if it is one picture that fills the screen, else null.
export function gnomePicture() {
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    const scheme = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).get_enum('color-scheme');
    const uri = settings.get_string(scheme === GDesktopEnums.ColorScheme.PREFER_DARK ? 'picture-uri-dark' : 'picture-uri');
    return settings.get_enum('picture-options') === ZOOM && !uri.endsWith('.xml') ? Gio.File.new_for_uri(uri).get_path() : null;
}

// The Meta.Background that draws {files, blend}, once it is loaded; null if it cannot be.
export const drawn = ({files, blend}) => new Promise(resolve => {
    const backdrop = new Backdrop(() => resolve(backdrop.background), () => resolve(null));
    backdrop.show(files, blend, ZOOM);
});

// The pixels of a picture, by their place on a screen that it fills like GNOME's "Zoom" does.
export class Pixels {
    constructor(pixbuf, screen) {
        this._bytes = pixbuf.read_pixel_bytes().toArray();
        this._stride = pixbuf.rowstride;
        this._channels = pixbuf.n_channels;
        this._size = [pixbuf.width, pixbuf.height];
        this._scale = Math.max(screen.width / pixbuf.width, screen.height / pixbuf.height);
        this._offset = [screen.width - pixbuf.width * this._scale, screen.height - pixbuf.height * this._scale].map(v => v / 2);
    }

    // the whole picture, for a shader
    get texture() {
        if (!this._texture) {
            const image = new Clutter.Image();
            const [width, height] = this._size;
            image.set_bytes(this._bytes, this._channels === 4 ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888,
                width, height, this._stride);
            this._texture = image.get_texture();
        }
        return this._texture;
    }

    // place of a part of the screen within the whole picture: [x, y, width, height], each 0..1
    share({x, y, width, height}) {
        const [w, h] = this._size.map(v => v * this._scale);
        return [(x - this._offset[0]) / w, (y - this._offset[1]) / h, width / w, height / h];
    }

    // calls visit(bytes, place of the pixel in them) for up to 48 x 24 points spread over a part of the screen
    _visit(box, visit) {
        const [x0, y0, w, h] = this.share(box);
        const at = (share, size) => Math.min(size - 1, Math.max(0, Math.floor(share * size)));
        for (let j = 0; j < 24; j++) {
            const row = at(y0 + (j + 0.5) / 24 * h, this._size[1]) * this._stride;
            for (let i = 0; i < 48; i++)
                visit(this._bytes, row + at(x0 + (i + 0.5) / 48 * w, this._size[0]) * this._channels);
        }
    }

    // [[r, g, b], ...] of a part of the screen
    sample(box) {
        const points = [];
        this._visit(box, (bytes, i) => points.push([bytes[i], bytes[i + 1], bytes[i + 2]]));
        return points;
    }

    // How much of a part of the screen it covers, 0..1. Asked for many places, so it must not create objects: with one
    // for each point, GJS 1.80 collected garbage in slices, blocks every callback in between, and the Shell hung after
    // some 20 locks.
    cover(box) {
        let sum = 0;
        this._visit(box, (bytes, i) => (sum += bytes[i + 3]));
        return sum / (48 * 24 * 255);
    }
}

// A small version to choose colours by, of {files, blend} or of GNOME's wallpaper. null if there is no single picture.
export async function small(look, screen, cancellable) {
    try {
        const path = look ? look.files[look.blend < 0.5 ? 0 : 1] : gnomePicture();
        const stream = await (await picture(path, cancellable)).read_async(GLib.PRIORITY_DEFAULT, cancellable);
        return new Pixels(await GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, 640, -1, true, cancellable), screen);
    } catch {
        cancellable.set_error_if_cancelled();
        return null;
    }
}

// Whether it is one the Depth module can have made
export const depthFolder = folder => typeof folder === 'string' && folder.startsWith(`${DEPTH_CACHE}/`) &&
    /^[0-9a-f]{8,64}$/.test(folder.slice(DEPTH_CACHE.length + 1));

// What is in front in the picture: {texture, pixels}; only the alpha of both means anything. null without one.
export async function foreground(folder, screen, cancellable) {
    try {
        need(depthFolder(folder));
        const {size} = await json(`${folder}/meta.json`, cancellable);
        const file = await picture(`${folder}/foreground.png`, cancellable, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, MAX_SIDE);
        const stream = await file.read_async(GLib.PRIORITY_DEFAULT, cancellable);
        const pixbuf = await GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable);
        need(pixbuf.has_alpha && size[0] === pixbuf.width && size[1] === pixbuf.height);
        const image = new Clutter.Image();
        image.set_bytes(pixbuf.read_pixel_bytes(), Cogl.PixelFormat.RGBA_8888, pixbuf.width, pixbuf.height, pixbuf.rowstride);
        return {texture: image.get_texture(), pixels: new Pixels(pixbuf, screen)};
    } catch {
        cancellable.set_error_if_cancelled();
        return null;
    }
}
