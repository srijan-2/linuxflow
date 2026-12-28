// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling Assistant, as Ubuntu ships it or from extensions.gnome.org. While it runs, tiling is its business: two of us
// would act on the same drag. It is turned off only while the user has asked for that in the preferences.
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

export const RIVALS = ['tiling-assistant@leleat-on-github', 'tiling-assistant@ubuntu.com'];
// It takes GNOME's edge tiling over between ACTIVATING and ACTIVE and gives it back between DEACTIVATING and INACTIVE.
// Ours has to be given back before the one and taken after the other.
const BUSY = [ExtensionState.ACTIVATING, ExtensionState.ACTIVE, ExtensionState.DEACTIVATING];

export class Rival {
    // onChange(): .running has another value
    constructor(settings, onChange) {
        this._settings = settings;
        this._onChange = onChange;
    }

    enable() {
        this.running = this._look();
        Main.extensionManager.connectObject('extension-state-changed', (_, {uuid}) => {
            if (RIVALS.includes(uuid))
                this._changed();
        }, this);
        this._settings.connectObject('changed::replace-tiling-assistant', () => this._sync(), this);
        if (this._paused.some(uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVE)) {
            this._settings.reset('paused-extensions'); // turned on again somewhere else
            this._settings.reset('replace-tiling-assistant');
        }
        this._sync();
    }

    // gone: Tiling was turned off by the user, not stopped by the lock screen
    disable(gone) {
        if (this._soon)
            GLib.source_remove(this._soon);
        this._soon = 0;
        Main.extensionManager.disconnectObject(this);
        this._settings.disconnectObject(this);
        if (gone)
            this._resume();
    }

    get _paused() {
        return this._settings.get_strv('paused-extensions');
    }

    _isBusy(uuid) {
        return BUSY.includes(Main.extensionManager.lookup(uuid)?.state);
    }

    _look() {
        return RIVALS.some(uuid => this._isBusy(uuid));
    }

    _changed() {
        // the user turned it on somewhere else, and meant it
        if (this._paused.some(uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVATING)) {
            this._settings.reset('paused-extensions');
            this._settings.reset('replace-tiling-assistant');
        }
        const running = this._look();
        if (running === this.running)
            return;
        this.running = running;
        this._onChange();
    }

    _sync() {
        if (!this._settings.get_boolean('replace-tiling-assistant')) {
            this._resume();
            return;
        }
        // GNOME restarts the extensions that came after the one it turns off, this one too: not while it is starting
        this._soon ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._soon = 0;
            const active = RIVALS.filter(uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVE);
            if (active.length && this._settings.get_boolean('replace-tiling-assistant')) {
                this._settings.set_strv('paused-extensions', active); // first, so it is known after a crash too
                active.forEach(uuid => Main.extensionManager.disableExtension(uuid));
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _resume() {
        const paused = this._paused.filter(uuid => RIVALS.includes(uuid));
        this._settings.reset('paused-extensions');
        paused.forEach(uuid => Main.extensionManager.enableExtension(uuid));
    }
}
