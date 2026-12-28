// SPDX-License-Identifier: GPL-2.0-or-later
// Control: what GNOME's quick settings, on-screen displays and notification list lack. Every part has its own switch
// in the module's settings and fails alone: one that cannot start is stopped and the others carry on.
import {Battery} from './control/battery.js';
import {Devices} from './control/devices.js';
import {Focus} from './control/focus.js';
import {Media} from './control/media.js';
import {Grouping, History} from './control/notifications.js';
import {Osd} from './control/osd.js';
import {giveBack} from './control/quiet.js';

const PARTS = {
    osd: ({theme}) => new Osd(theme),
    focus: (_c, settings) => new Focus(settings),
    battery: () => new Battery(),
    media: () => new Media(),
    grouping: () => new Grouping(),
    history: () => new History(),
    devices: (_c, settings) => new Devices(settings),
};

export class Control {
    static giveBack(context) {
        giveBack(context.settings('control'));
    }

    constructor(context) {
        this._context = context;
    }

    enable() {
        this._settings = this._context.settings('control');
        this._parts = new Map();
        this._settings.connectObject('changed', (_s, key) => key in PARTS && this._sync(key), this);
        Object.keys(PARTS).forEach(key => this._sync(key));
    }

    disable() {
        this._settings?.disconnectObject(this);
        [...this._parts?.keys() ?? []].reverse().forEach(key => this._stop(key));
        this._parts = this._settings = null;
    }

    _sync(key) {
        if (!this._settings.get_boolean(key))
            this._stop(key);
        else if (!this._parts.has(key))
            this._start(key);
    }

    _start(key) {
        const part = PARTS[key](this._context, this._settings);
        this._parts.set(key, part);
        try {
            part.enable();
        } catch (e) {
            logError(e, `Spaces: control ${key} could not start`);
            this._stop(key);
        }
    }

    _stop(key) {
        const part = this._parts.get(key);
        this._parts.delete(key);
        try {
            part?.disable();
        } catch (e) {
            logError(e, `Spaces: control ${key} did not stop cleanly`);
        }
    }
}
