// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling Assistant, as Ubuntu ships it or from extensions.gnome.org. While it runs, tiling is its business: two of us
// would act on the same drag. It is turned off only while the user has asked for that in the preferences.
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {pause, paused, resume, RIVALS} from './taken.js';

// It takes GNOME's edge tiling over between ACTIVATING and ACTIVE and gives it back between DEACTIVATING and INACTIVE.
// Ours has to be given back before the one and taken after the other.
const BUSY = [ExtensionState.ACTIVATING, ExtensionState.ACTIVE, ExtensionState.DEACTIVATING];

let returning = 0; // the source that brings them back after Tiling is off

export class Rival {
    // onChange(): .running has another value
    constructor(settings, onChange) {
        this._settings = settings;
        this._onChange = onChange;
    }

    enable() {
        if (returning) // on again before that happened
            GLib.source_remove(returning);
        returning = 0;
        this.running = this._look();
        Main.extensionManager.connectObject('extension-state-changed', (_, {uuid}) => {
            if (RIVALS.includes(uuid))
                this._changed();
        }, this);
        this._settings.connectObject('changed::replace-tiling-assistant', () => this._sync(), this);
        if (paused(this._settings).some(uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVE)) {
            this._settings.reset('paused-extensions'); // turned on again somewhere else
            this._settings.reset('replace-tiling-assistant');
        }
        this._sync();
    }

    // gone: Tiling or Spaces was turned off by the user, not stopped by the lock screen
    disable(gone) {
        if (this._soon)
            GLib.source_remove(this._soon);
        this._soon = 0;
        Main.extensionManager.disconnectObject(this);
        this._settings.disconnectObject(this);
        if (gone) {
            // a moment later: GNOME may be in the middle of writing the same two lists, and would write its older copy over ours
            returning ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                returning = 0;
                resume(this._settings);
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _isBusy(uuid) {
        return BUSY.includes(Main.extensionManager.lookup(uuid)?.state);
    }

    _look() {
        return RIVALS.some(uuid => this._isBusy(uuid));
    }

    _changed() {
        // the user turned it on somewhere else, and meant it
        if (paused(this._settings).some(uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVATING)) {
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
            resume(this._settings);
            return;
        }
        // GNOME restarts the extensions that came after the one it turns off, this one too: not while it is starting
        this._soon ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._soon = 0;
            const active = RIVALS.filter(uuid => Main.extensionManager.lookup(uuid)?.state === ExtensionState.ACTIVE);
            if (active.length && this._settings.get_boolean('replace-tiling-assistant'))
                pause(this._settings, active);
            return GLib.SOURCE_REMOVE;
        });
    }
}
