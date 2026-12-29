// SPDX-License-Identifier: GPL-2.0-or-later
// Watches the wallpaper and hands over a tiny copy of it whenever it is another picture:
// changed({data, width, height, rowstride, channels}), or changed(null) when there is none to read.
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeBG from 'gi://GnomeBG';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const SIZE = 72; // px, enough for colours and a few milliseconds to look through
const LIMIT = 80 * 1024 * 1024; // bytes; reading more is not worth a colour
const SETTLE = 400; // ms after the last write to the file

let last = {}; // {key, picture}: the screen lock turns extensions off, but the picture stays the same

export class Wallpaper {
    constructor(changed) {
        this._changed = changed;
        this._settings = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._settings.connectObject('changed', () => this._update(), this);
        this._interface.connectObject('changed::color-scheme', () => this._update(), this);
        this._update();
    }

    destroy() {
        this._stop();
        this._settings.disconnectObject(this);
        this._interface.disconnectObject(this);
    }

    _stop() {
        this._cancellable?.cancel();
        this._monitor?.disconnectObject(this);
        this._monitor?.cancel();
        this._monitor = null;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    _later(ms, seconds = false) {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = (seconds ? GLib.timeout_add_seconds : GLib.timeout_add)(GLib.PRIORITY_LOW, ms, () => {
            this._timer = 0;
            this._update();
            return GLib.SOURCE_REMOVE;
        });
    }

    _update() {
        this._stop();
        const cancellable = this._cancellable = new Gio.Cancellable();
        this._read(cancellable).then(
            picture => cancellable.is_cancelled() || this._changed(picture),
            e => {
                if (cancellable.is_cancelled())
                    return;
                console.log(`Spaces: no colours from the wallpaper (${e.name ?? 'error'} ${e.code ?? ''})`); // the message has the file name in it
                this._changed(null);
            });
    }

    async _read(cancellable) {
        if (this._settings.get_string('picture-options') === 'none') {
            const [ok, {red, green, blue}] = Clutter.Color.from_string(this._settings.get_string('primary-color'));
            return ok ? {data: [red, green, blue], width: 1, height: 1, rowstride: 3, channels: 3} : null;
        }
        const dark = this._interface.get_string('color-scheme') === 'prefer-dark';
        let file = Gio.File.new_for_commandline_arg(this._settings.get_string(dark ? 'picture-uri-dark' : 'picture-uri'));
        try {
            this._monitor = file.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, cancellable);
            this._monitor.connectObject('changed', () => this._later(SETTLE), this);
        } catch (e) {
            if (cancellable.is_cancelled())
                throw e;
            // no inotify instance left: a new picture under the same name goes unnoticed, nothing else
        }
        if (file.get_basename().endsWith('.xml'))
            file = await this._slide(file, cancellable);

        const info = await new Promise((resolve, reject) => file.query_info_async('standard::size,time::modified,time::modified-usec',
            Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_LOW, cancellable,
            (f, res) => attempt(resolve, reject, () => f.query_info_finish(res))));
        const key = [file.get_uri(), info.get_size(), info.get_modification_date_time()?.to_unix_usec()].join();
        if (key === last.key)
            return last.picture;
        if (info.get_size() > LIMIT)
            throw new Error('the file is too big');
        const stream = await new Promise((resolve, reject) => file.read_async(GLib.PRIORITY_LOW, cancellable,
            (f, res) => attempt(resolve, reject, () => f.read_finish(res))));
        // decoded and scaled down in a thread of its own
        const pixbuf = await new Promise((resolve, reject) => GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
            stream, SIZE, SIZE, true, cancellable,
            (_, res) => attempt(resolve, reject, () => GdkPixbuf.Pixbuf.new_from_stream_finish(res))));
        stream.close_async(GLib.PRIORITY_LOW, null, null);
        const picture = {
            data: pixbuf.get_pixels(), width: pixbuf.width, height: pixbuf.height,
            rowstride: pixbuf.rowstride, channels: pixbuf.n_channels,
        };
        last = {key, picture};
        return picture;
    }

    // A wallpaper that changes with the time of day: the picture it shows now, and another look when that ends
    async _slide(file, cancellable) {
        const show = new GnomeBG.BGSlideShow({file});
        await new Promise(resolve => show.load_async(cancellable, resolve));
        if (cancellable.is_cancelled() || !show.get_num_slides())
            throw new Error('the slideshow is empty');
        const {width, height} = Main.layoutManager.primaryMonitor;
        const [progress, duration, , first, second] = show.get_current_slide(width, height);
        this._later(Math.min(Math.max(duration * (1 - progress), 60), 86400), true);
        return Gio.File.new_for_path(second && progress > 0.5 ? second : first);
    }
}

function attempt(resolve, reject, finish) {
    try {
        resolve(finish());
    } catch (e) {
        reject(e);
    }
}
