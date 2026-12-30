// SPDX-License-Identifier: GPL-2.0-or-later
// The cover of what is playing. Its address comes from any app, so it is treated as hostile: a regular file, or an https
// address only if the user asked for that, of a limited size, one of two formats, decoded only if its dimensions are
// sensible. Other decoders (SVG can take minutes) are never reached.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {regular} from './picture.js';

const MAX_BYTES = 8 << 20, MAX_SIDE = 2048, KEEP = 900;
const MAGIC = {png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff]};

Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async', 'read_bytes_finish');

async function bytes(file, cancellable) {
    const stream = await file.read_async(GLib.PRIORITY_DEFAULT, cancellable);
    const parts = [];
    let total = 0;
    try {
        for (;;) {
            const part = await stream.read_bytes_async(1 << 18, GLib.PRIORITY_DEFAULT, cancellable);
            if (!part.get_size())
                return parts;
            total += part.get_size();
            if (total > MAX_BYTES)
                throw new Error('too large');
            parts.push(part);
        }
    } finally {
        stream.close(null);
    }
}

function decode(parts) {
    const head = parts[0]?.toArray() ?? [];
    const type = Object.keys(MAGIC).find(name => MAGIC[name].every((byte, i) => head[i] === byte));
    if (!type)
        return null;
    const loader = GdkPixbuf.PixbufLoader.new_with_type(type);
    let fits = false;
    loader.connect('size-prepared', (_, width, height) => {
        fits = width <= MAX_SIDE && height <= MAX_SIDE;
        const scale = Math.min(1, KEEP / Math.max(width, height));
        // 0 by 0 makes the loader give up before it allocates anything; any other size does not
        loader.set_size(fits ? Math.max(1, Math.round(width * scale)) : 0, fits ? Math.max(1, Math.round(height * scale)) : 0);
    });
    for (const part of parts)
        loader.write_bytes(part);
    loader.close();
    return fits ? loader.get_pixbuf() : null;
}

// The liveliest colour of the cover, for light around it
export function accent(pixbuf) {
    const data = pixbuf.read_pixel_bytes().toArray();
    const {width, height, rowstride, n_channels: n} = pixbuf;
    const sum = [0, 0, 0];
    let total = 0;
    for (let j = 0; j < 24; j++) {
        for (let i = 0; i < 24; i++) {
            const at = Math.floor((j + 0.5) / 24 * height) * rowstride + Math.floor((i + 0.5) / 24 * width) * n;
            const [r, g, b] = [data[at], data[at + 1], data[at + 2]];
            const weight = 0.02 + ((Math.max(r, g, b) - Math.min(r, g, b)) / 255) ** 2;
            [r, g, b].forEach((v, k) => (sum[k] += v * weight));
            total += weight;
        }
    }
    return sum.map(v => Math.round(v / total));
}

// {content, width, height, accent} or null
export async function load(url, online, cancellable) {
    try {
        let file;
        if (url.startsWith('file://'))
            file = await regular(Gio.File.new_for_uri(url).get_path(), MAX_BYTES, cancellable);
        else if (online && url.startsWith('https://'))
            file = Gio.File.new_for_uri(url);
        else
            return null;
        const pixbuf = decode(await bytes(file, cancellable));
        if (!pixbuf)
            return null;
        const content = new Clutter.Image();
        content.set_bytes(pixbuf.read_pixel_bytes(), pixbuf.has_alpha ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888,
            pixbuf.width, pixbuf.height, pixbuf.rowstride);
        return {content, width: pixbuf.width, height: pixbuf.height, accent: accent(pixbuf)};
    } catch {
        cancellable.set_error_if_cancelled();
        return null;
    }
}
