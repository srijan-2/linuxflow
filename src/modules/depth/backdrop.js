// SPDX-License-Identifier: GPL-2.0-or-later
// One wallpaper as GNOME's own background actors draw it, so every one of them can show it: on the desktop, in the
// overview with its round corners, and while workspaces slide.
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';

export class Backdrop {
    // ready(old) when there is another .background to show; old may then go. failed() when a file is unusable.
    constructor(ready, failed) {
        this.background = null;
        this._ready = ready;
        this._failed = failed;
        this._waiting = [];
    }

    // One picture or, with 0 < t < 1, a mix of two. What was there stays until the new files are loaded.
    show(files, t, style) {
        const id = JSON.stringify([files, style]);
        if (id === this._id) {
            if (t !== this._t && this.background) {
                this._t = t;
                this._draw(files, style);
            }
            this._t = t;
            return;
        }
        this._id = id;
        this._t = t;
        this._stopWaiting();
        const cache = Meta.BackgroundImageCache.get_default();
        const images = [...new Set(files)].map(f => cache.load(Gio.File.new_for_path(f)));
        const next = () => {
            if (!images.every(image => image.is_loaded()))
                return;
            this._stopWaiting();
            if (!images.every(image => image.get_success())) {
                this._failed();
                return;
            }
            const old = this.background;
            this.background = new Meta.Background({meta_display: global.display});
            this._draw(files, style);
            this._ready(old);
        };
        this._waiting = images.filter(image => !image.is_loaded());
        if (this._waiting.length)
            this._waiting.forEach(image => image.connectObject('loaded', next, this));
        else
            next();
    }

    destroy() {
        this._stopWaiting();
        this._id = null;
        const old = this.background;
        this.background = null;
        return old;
    }

    _stopWaiting() {
        this._waiting.forEach(image => image.disconnectObject(this));
        this._waiting = [];
    }

    _draw([a, b], style) {
        const file = path => Gio.File.new_for_path(path);
        if (a !== b && this._t > 0)
            this.background.set_blend(file(a), file(b), this._t, style);
        else
            this.background.set_file(file(a), style);
    }
}
