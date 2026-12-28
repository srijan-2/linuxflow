// SPDX-License-Identifier: GPL-2.0-or-later
// Window and desktop animations. Each group can be left to GNOME.
import St from 'gi://St';

import {ShowDesktop} from './motion/desktop.js';
import {Launch} from './motion/launch.js';
import {Minimise} from './motion/minimise.js';
import {Popups} from './motion/popups.js';
import {Windows} from './motion/windows.js';
import {WorkspaceSwitch} from './motion/workspaces.js';

// setting: [is it on, its parts]
const GROUPS = {
    windows: [s => s.get_boolean('windows'), Windows, ShowDesktop],
    minimise: [s => s.get_string('minimise') !== 'gnome', Minimise],
    workspaces: [s => s.get_boolean('workspaces'), WorkspaceSwitch],
    popups: [s => s.get_boolean('popups'), Popups],
    launch: [s => s.get_boolean('launch'), Launch],
};

export class Motion {
    constructor(context) {
        this._context = context;
        this._running = new Map();
    }

    enable() {
        this._settings = this._context.settings('motion');
        this._slowDown = St.Settings.get().slow_down_factor;
        this._setSpeed();
        this._settings.connectObject('changed::speed', () => this._setSpeed(), this);
        for (const name of Object.keys(GROUPS)) {
            this._settings.connectObject(`changed::${name}`, () => this._sync(name), this);
            this._sync(name);
        }
    }

    disable() {
        this._settings?.disconnectObject(this);
        [...this._running.keys()].reverse().forEach(name => this._stop(name));
        if (this._slowDown)
            St.Settings.get().slow_down_factor = this._slowDown;
        this._settings = this._slowDown = null;
    }

    // the Shell's own factor, so what is left to GNOME and the other modules keep the same pace
    _setSpeed() {
        St.Settings.get().slow_down_factor = this._slowDown / this._settings.get_double('speed');
    }

    _sync(name) {
        const [wanted, ...parts] = GROUPS[name];
        const on = wanted(this._settings);
        if (on === this._running.has(name))
            return;
        if (!on) {
            this._stop(name);
            return;
        }
        const running = [];
        this._running.set(name, running); // before enable(), so disable() reaches a half-started one
        for (const Part of parts) {
            running.push(new Part(this._context, this._settings));
            running.at(-1).enable();
        }
    }

    _stop(name) {
        const parts = this._running.get(name);
        this._running.delete(name);
        parts.forEach(part => part.disable());
    }
}
