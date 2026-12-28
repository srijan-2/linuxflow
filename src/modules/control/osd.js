// SPDX-License-Identifier: GPL-2.0-or-later
// On-screen displays (I5): GNOME (and gnome-settings-daemon through the Shell's ShowOSD) asks osdWindowManager to show
// volume, brightness, keyboard light, microphone, device names. This shows them as one compact pill per monitor in the
// look of Spaces. It updates in place while keys repeat, never takes focus, and takes any content GNOME sends.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';

const STAY = 1500; // ms on screen after the last change, as in GNOME

const Pill = GObject.registerClass(
class Pill extends St.Widget {
    constructor(monitor, theme) {
        super({
            layout_manager: new Clutter.BinLayout(), visible: false, reactive: false,
            x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.END,
        });
        this.add_constraint(new Layout.MonitorConstraint({index: monitor, work_area: true}));

        this._box = new St.BoxLayout({
            style_class: 'sp-surface-raised sp-control-osd', accessible_role: Atk.Role.NOTIFICATION,
        });
        this._icon = new St.Icon({style_class: 'sp-text sp-control-osd-icon', y_align: Clutter.ActorAlign.CENTER});
        this._label = new St.Label({style_class: 'sp-text sp-control-osd-label', visible: false});
        this._track = new St.Widget({style_class: 'sp-chip sp-control-track', layout_manager: new Clutter.BinLayout()});
        this._fill = new St.Widget({
            style_class: 'sp-lume sp-control-fill', x_expand: true, y_expand: true, pivot_point: new Graphene.Point({x: 0, y: 0.5}),
        });
        // where 100 % is, when the level may go beyond it
        this._mark = new St.Widget({style_class: 'sp-separator sp-control-mark', x_align: Clutter.ActorAlign.START, visible: false});
        this._track.add_child(this._fill);
        this._track.add_child(this._mark);
        const text = new St.BoxLayout({vertical: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'sp-control-osd-text'});
        text.add_child(this._label);
        text.add_child(this._track);
        this._box.add_child(this._icon);
        this._box.add_child(text);
        this.add_child(this._box);
        this._track.connect('notify::allocation', () => this._placeMark());
        this._max = 1;
        this.connect('destroy', () => this._onDestroy());
        this._backdrop = theme.backdrop(this._box);
        Main.uiGroup.add_child(this);
    }

    present(icon, label, level, maxLevel) {
        this._icon.gicon = icon ?? null;
        this._label.visible = label != null;
        if (label != null)
            this._label.text = String(label).replace(/\s+/g, ' ').slice(0, 200);
        this._track.visible = Number.isFinite(level);
        if (this._track.visible) {
            this._max = Number.isFinite(maxLevel) && maxLevel > 0 ? maxLevel : 1;
            const to = Math.min(Math.max(level / this._max, 0), 1);
            if (this.visible)
                this._fill.ease({scale_x: to, duration: TIME.quick, mode: CURVE.move}); // takes over from where it is
            else
                this._fill.scale_x = to;
            this._mark.visible = this._max > 1.001;
            this._placeMark();
        }
        this._box.accessible_name = [label, percent(level)].filter(Boolean).join(', ');

        if (!this.visible) {
            Meta.disable_unredirect_for_display(global.display);
            this._unredirected = true;
            this.show();
            this.opacity = 0;
            this._box.translation_y = 12;
            this.get_parent().set_child_above_sibling(this, null);
        }
        this.ease({opacity: 255, duration: TIME.quick, mode: CURVE.enter});
        this._box.ease({translation_y: 0, duration: TIME.normal, mode: CURVE.enter});
        this._restartTimer();
    }

    cancel() {
        if (this._timer)
            this._hide();
    }

    _restartTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, STAY, () => this._hide());
        GLib.Source.set_name_by_id(this._timer, '[spaces] osd hide');
    }

    _hide() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this.ease({
            opacity: 0, duration: TIME.quick, mode: CURVE.leave,
            onComplete: () => this._reset(),
        });
        return GLib.SOURCE_REMOVE;
    }

    _reset() {
        this.hide();
        this._release();
    }

    _release() {
        if (this._unredirected)
            Meta.enable_unredirect_for_display(global.display);
        this._unredirected = false;
    }

    _placeMark() {
        this._mark.translation_x = this._track.width / this._max;
    }

    _onDestroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._release();
    }
});

const percent = level => Number.isFinite(level) ? `${Math.round(100 * level)} %` : '';

export class Osd {
    constructor(theme) {
        this._theme = theme;
    }

    enable() {
        const manager = Main.osdWindowManager;
        if (typeof manager?.show !== 'function' || typeof manager?.hideAll !== 'function')
            throw new Error('GNOME has no osdWindowManager to take over');
        manager.hideAll(); // whatever GNOME's own windows were showing
        this._pills = [];
        this._monitorsChanged();
        Main.layoutManager.connectObject('monitors-changed', () => this._monitorsChanged(), this);
        // own properties of the instance, removed again with delete: the prototype's methods may belong to another
        // module (Glass patches them) that must be free to put its own back whenever it likes
        manager.hideAll = () => this._pills.forEach(p => p.cancel());
        manager.show = (monitor, icon, label, level, maxLevel) => {
            this._pills.forEach((pill, i) => {
                if (monitor === -1 || i === monitor)
                    pill.present(icon, label, level, maxLevel);
                else
                    pill.cancel();
            });
        };
    }

    disable() {
        delete Main.osdWindowManager.show;
        delete Main.osdWindowManager.hideAll;
        Main.layoutManager.disconnectObject(this);
        this._pills?.forEach(p => p?.destroy());
        this._pills = null;
    }

    _monitorsChanged() {
        const n = Main.layoutManager.monitors.length;
        for (let i = this._pills.length; i < n; i++)
            this._pills[i] = new Pill(i, this._theme);
        this._pills.splice(n).forEach(p => p.destroy());
    }
}
