// SPDX-License-Identifier: GPL-2.0-or-later
// Runs only while the screen is locked (session mode "unlock-dialog"), when the main extension does not.
// It dresses GNOME's own lock screen and must never be the reason there is none: any error takes everything
// of ours away again. The password prompt is GNOME's; nothing here looks at it or listens to its keys.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Face} from './face.js';
import {Guard} from './guard.js';

const MAX_STARTS = 20; // in one lock. Something that keeps changing the lock screen gets it to itself

export default class SpacesLock extends Extension {
    // Returns at once: GNOME waits for this before it goes on with other extensions.
    enable() {
        this._starts = 0;
        this._start();
    }

    _start() {
        this._guard?.close();
        if (this._starts++ >= MAX_STARTS)
            return;
        const guard = this._guard = new Guard();
        guard.wrap(() => {
            const again = () => this._start();
            // other screens, or another extension that puts its own clock here: from the start
            guard.connect(Main.layoutManager, 'monitors-changed', again);
            const dialog = Main.screenShield._dialog;
            // unlocked in the middle of locking it can go before GNOME turns us off, and takes the clock out of its stack
            guard.connect(dialog, 'destroy', () => guard.close());
            guard.connect(dialog._stack, 'child-added', again);
            guard.connect(dialog._stack, 'child-removed', again);
            // GNOME's accessibility menu is on the lock screen, too
            guard.connect(St.Settings.get(), 'notify::high-contrast', again);
            guard.connect(new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}), 'changed::text-scaling-factor', again);
            // another wallpaper while locked: from the start, once everything about it is set
            const later = () => {
                this._soon ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
                    this._soon = 0;
                    again();
                    return GLib.SOURCE_REMOVE;
                });
            };
            const wallpaper = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
            for (const key of ['picture-uri', 'picture-uri-dark', 'picture-options'])
                guard.connect(wallpaper, `changed::${key}`, later);
            guard.undo(() => {
                this._soon && GLib.source_remove(this._soon);
                this._soon = 0;
            });
            this._face = new Face(guard, dialog, this.getSettings());
            return this._face.show();
        })();
    }

    // Session mode "unlock-dialog": all this extension does is dress the lock screen, so it can only run there.
    // It connects to no keyboard events.
    disable() {
        this._guard?.close();
        this._guard = this._face = null;
    }
}
