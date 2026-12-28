// SPDX-License-Identifier: GPL-2.0-or-later
// An app is starting: a lume goes to and fro under the workspace name until its window is there.
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {reduced, TIME} from '../../ui/motion.js';

const PATIENCE = 10; // s

export class Launch {
    constructor(context) {
        this._context = context;
    }

    enable() {
        this._starting = new Set();
        Shell.AppSystem.get_default().connectObject('app-state-changed', (_, app) => this._changed(app), this);
    }

    disable() {
        Shell.AppSystem.get_default().disconnectObject(this);
        this._stop();
    }

    _changed(app) {
        // the dock shows it at the icon
        if (app.state === Shell.AppState.STARTING && !this._context.module('dock'))
            this._start(app);
        else if (this._starting.delete(app) && !this._starting.size)
            this._stop();
    }

    _start(app) {
        this._starting.add(app);
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, PATIENCE, () => {
            this._timeout = 0;
            this._stop();
            return GLib.SOURCE_REMOVE;
        });
        if (this._lume)
            return;
        const {indicator} = this._context;
        const [x, y] = indicator.get_transformed_position();
        const [width, height] = indicator.get_transformed_size();
        this._lume = new St.Widget({style_class: 'sp-lume', width: 24, height: 3, x, y: y + height - 3});
        Main.uiGroup.add_child(this._lume);
        if (reduced()) // it says the same standing still
            this._lume.x = x + (width - 24) / 2;
        else
            this._lume.ease({
                translation_x: Math.max(width - 24, 24),
                duration: 2 * TIME.slow, mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                repeatCount: -1, autoReverse: true,
            });
    }

    _stop() {
        this._starting?.clear();
        if (this._timeout)
            GLib.source_remove(this._timeout);
        this._timeout = 0;
        const lume = this._lume;
        this._lume = null;
        lume?.destroy();
    }
}
