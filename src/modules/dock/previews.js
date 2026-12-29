// SPDX-License-Identifier: GPL-2.0-or-later
// Live pictures of one app's windows, next to its icon.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';

const PICTURE = {width: 220, height: 132}, NARROWEST = 120, PADDING = 8;

export class Previews {
    // parent: where the pop-up lives. anchor(actor, item): puts an actor beside an item. away: shift towards the screen edge
    constructor({parent, theme, workspaces, vertical, anchor, away, changed, back}) {
        Object.assign(this, {_workspaces: workspaces, _anchor: anchor, _away: away, _changed: changed, _back: back});
        this.item = null;
        this.keep = false;
        this._windows = [];
        this.box = new St.BoxLayout({
            style_class: 'sp-surface sp-dock-previews', vertical, reactive: true, track_hover: true, visible: false,
            accessible_role: Atk.Role.POPUP_MENU,
        });
        parent.add_child(this.box);
        theme.backdrop(this.box);
        this.box.connect('notify::hover', () => changed());
        this.box.connect('key-press-event', (_, event) => this._onKey(event));
        this._shut = {
            [Clutter.KEY_Escape]: true,
            [away.translation_y > 0 ? Clutter.KEY_Down : away.translation_x > 0 ? Clutter.KEY_Right : Clutter.KEY_Left]: true,
        };
    }

    destroy() {
        this._unfollow();
        this.box.destroy();
    }

    get hover() {
        return this.box.hover;
    }

    get focused() {
        const {key_focus: focus} = global.stage;
        return !!focus && this.box.contains(focus);
    }

    // windows: Meta.Windows, the most recent first. Without any it closes.
    show(item, windows) {
        if (!windows.length) {
            this.close();
            return;
        }
        const moving = this.item;
        const same = moving === item && windows.length === this._windows.length && windows.every(w => this._windows.includes(w));
        if (same)
            return;
        const from = moving && this.box.get_position();
        const focused = this.focused || this.keep;
        this.keep = false;
        this._unfollow();
        this.item = item;
        this._windows = windows;
        this.box.accessible_name = `Windows of ${item.title}`;
        this.box.destroy_all_children();
        this._fill(windows);
        this.box.show();
        this._anchor(this.box, item);
        this.box.remove_all_transitions();
        if (moving) {
            // from where it was: no closing and opening between two icons
            const [x, y] = this.box.get_position();
            this.box.set({translation_x: from[0] - x, translation_y: from[1] - y, opacity: 255});
            this.box.ease({translation_x: 0, translation_y: 0, duration: TIME.normal, mode: CURVE.move});
        } else {
            this.box.set({...this._away, opacity: 0});
            this.box.ease({translation_x: 0, translation_y: 0, opacity: 255, duration: TIME.normal, mode: CURVE.enter});
        }
        if (focused)
            this.focus();
        this._changed();
    }

    focus() {
        this.box.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
    }

    close() {
        if (!this.item)
            return;
        if (this.focused || this.keep)
            this._back(this.item);
        this.keep = false;
        this._unfollow();
        this.item = null;
        this._windows = [];
        this.box.ease({
            ...this._away, opacity: 0, duration: TIME.quick, mode: CURVE.leave,
            onComplete: () => {
                this.box.hide();
                this.box.destroy_all_children();
            },
        });
        this._changed();
    }

    _unfollow() {
        this._windows.forEach(window => window.disconnectObject(this));
    }

    _fill(windows) {
        const {scaleFactor: unit} = St.ThemeContext.get_for_stage(global.stage);
        const parent = this.box.get_parent();
        const room = this.box.vertical ? parent.height : parent.width;
        const text = 40; // px for the title below a picture
        const share = room * 0.9 / windows.length / unit - 2 * PADDING - (this.box.vertical ? text : 0);
        const most = this.box.vertical ? PICTURE.height : PICTURE.width;
        // shortcut: pictures get smaller until 9 (6 at the side) on a 1280 px screen; the menu lists every window
        const least = this.box.vertical ? 60 : NARROWEST;
        const count = share < least ? Math.max(1, Math.floor(room * 0.9 / unit / (least + 2 * PADDING + (this.box.vertical ? text : 0)))) : windows.length;
        const size = Math.max(least, Math.min(most, share));
        const max = this.box.vertical
            ? {width: PICTURE.width * unit, height: size * unit} : {width: size * unit, height: PICTURE.height * unit};
        windows.slice(0, count).forEach(window => this.box.add_child(this._card(window, max, unit)));
    }

    _card(window, max, unit) {
        const here = window.located_on_workspace(global.workspace_manager.get_active_workspace());
        const where = here ? null : this._workspaces.nameOf(window.get_workspace());
        const about = [where, window.minimized ? 'Minimised' : null].filter(Boolean).join(' · ');
        const name = () => window.title || this.item.title;

        const card = new St.Button({style_class: 'sp-row sp-dock-card', can_focus: true, y_align: Clutter.ActorAlign.START});
        const column = new St.BoxLayout({vertical: true, style_class: 'sp-dock-column'});
        card.child = column;

        const frame = window.get_frame_rect(), buffer = window.get_buffer_rect();
        const scale = Math.min(max.width / frame.width, max.height / frame.height, 1);
        const picture = new Clutter.Actor({
            clip_to_allocation: true, x_align: Clutter.ActorAlign.CENTER,
            width: Math.round(frame.width * scale), height: Math.round(frame.height * scale),
        });
        picture.add_child(new Clutter.Clone({
            source: window.get_compositor_private(), opacity: window.minimized ? 150 : 255,
            x: (buffer.x - frame.x) * scale, y: (buffer.y - frame.y) * scale,
            width: buffer.width * scale, height: buffer.height * scale,
        }));
        const width = Math.max(picture.width, NARROWEST * unit);
        const middle = new St.Widget({layout_manager: new Clutter.BinLayout(), width});
        middle.add_child(picture);
        column.add_child(middle);

        const row = new St.BoxLayout({width, style_class: 'sp-dock-caption'});
        const lines = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        const title = new St.Label({style_class: 'sp-text', text: name()});
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        lines.add_child(title);
        if (about)
            lines.add_child(new St.Label({style_class: 'sp-small', text: about}));
        row.add_child(lines);
        const close = () => window.delete(global.get_current_time());
        const button = new St.Button({
            style_class: 'sp-button sp-dock-close', can_focus: true, y_align: Clutter.ActorAlign.CENTER,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
        });
        button.connect('clicked', close);
        row.add_child(button);
        column.add_child(row);

        const named = () => {
            title.text = name();
            card.accessible_name = [name(), about].filter(Boolean).join(', ');
            button.accessible_name = `Close ${name()}`;
        };
        named();
        card.connect('clicked', () => {
            this.close();
            Main.activateWindow(window);
        });
        card.connect('key-press-event', (_, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Delete)
                return Clutter.EVENT_PROPAGATE;
            if (!(event.get_flags() & Clutter.EventFlags.FLAG_REPEATED)) // one press, one window
                close();
            return Clutter.EVENT_STOP;
        });
        window.connectObject('notify::title', named, 'unmanaging', () => {
            this.keep = this.focused; // GNOME is about to give the keyboard to another window; it belongs here
        }, this);
        return card;
    }

    _onKey(event) {
        if (!this._shut[event.get_key_symbol()])
            return Clutter.EVENT_PROPAGATE;
        this.close();
        return Clutter.EVENT_STOP;
    }
}
