// SPDX-License-Identifier: GPL-2.0-or-later
// One line that says what a shortcut just did, and goes away by itself.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';

const STAY = 1800; // ms

export class Toast {
    constructor(theme) {
        this._theme = theme;
    }

    show(icon, text) {
        this.destroy();
        this._box = new St.BoxLayout({
            style_class: 'sp-surface sp-flow-toast', accessible_role: Atk.Role.NOTIFICATION, accessible_name: text,
        });
        this._box.add_child(new St.Icon({icon_name: icon, icon_size: 16, y_align: Clutter.ActorAlign.CENTER}));
        this._box.add_child(new St.Label({text, y_align: Clutter.ActorAlign.CENTER}));
        Main.uiGroup.add_child(this._box);
        this._theme.backdrop(this._box); // goes with the box

        const area = Main.layoutManager.getWorkAreaForMonitor(global.display.get_current_monitor());
        const [, , width, height] = this._box.get_preferred_size();
        this._box.set_position(Math.round(area.x + (area.width - width) / 2),
            Math.round(area.y + area.height * 0.86 - height));
        this._box.set({opacity: 0, translation_y: 8});
        this._box.ease({opacity: 255, translation_y: 0, duration: TIME.normal, mode: CURVE.enter});
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, STAY, () => {
            this._timer = 0;
            this._box.ease({
                opacity: 0, translation_y: 8, duration: TIME.quick, mode: CURVE.leave, onComplete: () => this.destroy(),
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._box?.destroy();
        this._box = null;
    }
}
