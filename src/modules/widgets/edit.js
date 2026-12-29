// SPDX-License-Identifier: GPL-2.0-or-later
// Edit mode (J5): the widgets come up over the windows on a visible grid. Drag to move, small/medium, remove, an add list.
// Esc or Done ends it. Everything also works from the keyboard alone: Tab picks a widget, the arrows move it,
// + and - change its size, Delete removes it. Every change is stored at once as cells from the nearest corner.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {KINDS, place, resize, sizeOf} from './logic.js';

const ARROWS = {
    [Clutter.KEY_Left]: [-1, 0], [Clutter.KEY_Right]: [1, 0], [Clutter.KEY_Up]: [0, -1], [Clutter.KEY_Down]: [0, 1],
    [Clutter.KEY_KP_Left]: [-1, 0], [Clutter.KEY_KP_Right]: [1, 0], [Clutter.KEY_KP_Up]: [0, -1], [Clutter.KEY_KP_Down]: [0, 1],
};
const BIGGER = [Clutter.KEY_plus, Clutter.KEY_KP_Add, Clutter.KEY_equal];
const SMALLER = [Clutter.KEY_minus, Clutter.KEY_KP_Subtract, Clutter.KEY_underscore];
const REMOVE = [Clutter.KEY_Delete, Clutter.KEY_KP_Delete, Clutter.KEY_BackSpace];

function button(text, name, onClick, icon) {
    const b = new St.Button({style_class: 'sp-button sp-widget-button', can_focus: true, accessible_name: name,
        child: icon ? new St.Icon({icon_name: icon, style_class: 'sp-text sp-widget-tool-icon'}) : null, label: icon ? null : text});
    b.connect('clicked', onClick);
    return b;
}

export class Edit {
    // widgets: the module (cards, geometry, wanted(), save(entries), addable(), root, theme)
    constructor(widgets) {
        this._w = widgets;
        this._handles = new Map(); // kind -> handle
    }

    get active() {
        return !!this._shield;
    }

    start(done) {
        const w = this._w;
        const {monitor, gx, gy, cols, rows, cell} = w.geometry;
        this._done = done;
        this._shield = new St.Widget({name: 'spaces-widgets-edit', reactive: true, width: global.stage.width, height: global.stage.height});
        Main.layoutManager.uiGroup.add_child(this._shield);
        this._grab = Main.pushModal(this._shield, {actionMode: Shell.ActionMode.POPUP});
        if (!this._grab) {
            this.stop();
            return false;
        }
        const veil = new St.Widget({style_class: 'sp-surface-low sp-widget-veil', opacity: 120,
            x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height});
        this._shield.add_child(veil);
        const lines = new St.DrawingArea({style_class: 'sp-soft', x: gx, y: gy, width: cols * cell, height: rows * cell});
        lines.connect('repaint', area => this._lines(area, cols, rows, cell));
        w.theme.connectObject('changed', () => lines.queue_repaint(), this);
        this._shield.add_child(lines);
        this._lines_ = lines;
        this._parent = w.root.get_parent();
        this._parent.remove_child(w.root);
        this._shield.add_child(w.root);
        this._handleBox = new Clutter.Actor();
        this._shield.add_child(this._handleBox);
        this._toolBox = new Clutter.Actor(); // above every handle, or a neighbour could cover a button
        this._shield.add_child(this._toolBox);
        this._buildBar(monitor);
        this._shield.connectObject(
            'key-press-event', (_a, event) => this._key(event),
            'motion-event', (_a, event) => this._drag && this._move(event),
            'button-release-event', () => this._drag && this._drop(), this);
        Main.overview.connectObject('showing', () => this.stop(), this);
        this.sync();
        (this._handles.values().next().value ?? this._finish).grab_key_focus();
        return true;
    }

    // Puts everything back; safe to call at any point of start()
    stop() {
        const w = this._w;
        const dragged = this._drag?.moved;
        Main.overview.disconnectObject(this);
        w.theme.disconnectObject(this);
        if (this._shield && w.root.get_parent() === this._shield) {
            this._shield.remove_child(w.root);
            this._parent.add_child(w.root);
        }
        if (this._grab)
            Main.popModal(this._grab);
        this._shield?.destroy();
        this._shield = this._grab = this._drag = this._bar = null;
        this._handles.clear();
        this._done?.();
        this._done = null;
        if (dragged)
            w.layout(); // it was not dropped anywhere
    }

    _lines(area, cols, rows, cell) {
        const cr = area.get_context();
        const c = area.get_theme_node().get_foreground_color();
        cr.setSourceRGBA(c.red / 255, c.green / 255, c.blue / 255, 0.3);
        cr.setLineWidth(1);
        for (let i = 0; i <= cols; i++) {
            cr.moveTo(i * cell + 0.5, 0);
            cr.lineTo(i * cell + 0.5, rows * cell);
        }
        for (let j = 0; j <= rows; j++) {
            cr.moveTo(0, j * cell + 0.5);
            cr.lineTo(cols * cell, j * cell + 0.5);
        }
        cr.stroke();
        cr.$dispose();
    }

    _buildBar(monitor) {
        const bar = new St.BoxLayout({style_class: 'sp-surface sp-widget-bar', vertical: true, accessible_name: 'Widget editor'});
        const top = new St.BoxLayout({style_class: 'sp-widget-row'});
        top.add_child(new St.Label({text: 'Edit widgets', style_class: 'sp-title', y_align: Clutter.ActorAlign.CENTER, x_expand: true}));
        this._finish = button('Done', 'Done', () => this.stop());
        top.add_child(this._finish);
        this._add = new St.BoxLayout({style_class: 'sp-widget-row'});
        this._note = new St.Label({style_class: 'sp-small'});
        bar.add_child(top);
        bar.add_child(this._add);
        bar.add_child(new St.Label({style_class: 'sp-small',
            text: 'Drag to move · arrows move · + and − change the size · Delete removes · Esc ends'}));
        bar.add_child(this._note);
        this._bar = bar;
        this._shield.add_child(bar);
        // in the middle: widgets are placed from the edges and corners, so that is where it is least in their way
        const place_ = () => bar.set_position(Math.round(monitor.x + (monitor.width - bar.width) / 2),
            Math.round(monitor.y + (monitor.height - bar.height) / 2));
        bar.connect('notify::width', place_);
        bar.connect('notify::height', place_);
    }

    // After any change: handles and the add list follow the cards
    sync() {
        if (!this._shield)
            return;
        const w = this._w;
        for (const [kind, handle] of this._handles) {
            if (!w.cards.get(kind)?.placed) {
                this._handles.delete(kind);
                if (this._drag?.handle === handle)
                    this._drag = null;
                handle._tools.destroy();
                handle.destroy();
            }
        }
        for (const [kind, card] of w.cards) {
            if (!card.placed)
                continue;
            let handle = this._handles.get(kind);
            if (!handle)
                this._handles.set(kind, handle = this._newHandle(kind));
            handle.set({width: card.actor.width, height: card.actor.height, accessible_name: `${KINDS[kind].title} widget, ${sizeOf(card).join(' by ')} cells`});
            handle._tools.get_children().forEach(b => (b.visible = b._shows(kind)));
            if (!this._drag || this._drag.handle !== handle)
                this._put(handle, card.target.x, card.target.y);
        }
        this._add.destroy_all_children();
        this._add.add_child(new St.Label({text: 'Add', style_class: 'sp-soft', y_align: Clutter.ActorAlign.CENTER}));
        for (const kind of w.addable())
            this._add.add_child(button(KINDS[kind].title, `Add ${KINDS[kind].title}`, () => this._create(kind)));
        this._add.get_children()[1] ?? this._add.add_child(new St.Label({text: 'everything is on the desktop', style_class: 'sp-soft'}));
    }

    _newHandle(kind) {
        const handle = new St.BoxLayout({style_class: 'sp-row sp-widget-handle', vertical: true, reactive: true, can_focus: true, track_hover: true});
        const tools = new St.BoxLayout({style_class: 'sp-widget-tools'});
        const tool = (name, icon, shows, act) => {
            const b = button('', `${name} ${KINDS[kind].title}`, () => act(), icon);
            b._shows = shows;
            tools.add_child(b);
        };
        const sizes = k => Object.keys(KINDS[k].sizes);
        tool('Make smaller', 'list-remove-symbolic', k => sizes(k).length > 1, () => this._size(kind, -1));
        tool('Make larger', 'list-add-symbolic', k => sizes(k).length > 1, () => this._size(kind, 1));
        tool('Remove', 'window-close-symbolic', () => true, () => this._remove(kind));
        handle._tools = tools; // hangs above the widget, so it never covers what the widget says
        this._toolBox.add_child(tools);
        handle.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            const [px, py] = event.get_coords();
            handle.grab_key_focus();
            this._drag = {handle, kind, dx: px - handle.x, dy: py - handle.y, moved: false};
            return Clutter.EVENT_STOP;
        });
        this._handleBox.add_child(handle);
        handle._kind = kind;
        return handle;
    }

    // a handle and its buttons together
    _put(handle, x, y) {
        handle.set_position(x, y);
        const [, width] = handle._tools.get_preferred_width(-1);
        handle._tools.set_position(Math.round(x + handle.width - width), Math.round(y - 36 * this._w.geometry.k));
    }

    // ---- changes: each one is stored at once ----

    _apply(entries, why) {
        if (!entries) {
            this._note.text = why;
            return false;
        }
        this._note.text = '';
        this._w.save(entries);
        this.sync();
        return true;
    }

    _nudge(kind, dx, dy) {
        const {cols, rows} = this._w.geometry;
        const at = this._w.cards.get(kind).cell;
        this._apply(place(this._w.wanted(), kind, at.col + dx, at.row + dy, cols, rows, true), 'No room there');
    }

    _size(kind, step) {
        const {cols, rows} = this._w.geometry;
        const sizes = Object.keys(KINDS[kind].sizes);
        const next = sizes[sizes.indexOf(this._w.cards.get(kind).size) + step];
        if (next)
            this._apply(resize(this._w.wanted(), kind, next, cols, rows), 'No room for that size');
    }

    _remove(kind) {
        const keys = [...this._handles.keys()];
        const nextKind = keys[keys.indexOf(kind) + 1] ?? keys[keys.indexOf(kind) - 1];
        this._apply(this._w.wanted().filter(e => e.kind !== kind));
        (this._handles.get(nextKind) ?? this._finish).grab_key_focus();
    }

    _create(kind) {
        const {cols, rows} = this._w.geometry;
        const list = [...this._w.wanted(), {kind, size: 'small', corner: 'tl', col: 0, row: 0}];
        if (this._apply(place(list, kind, 0, 0, cols, rows), 'No room for another widget'))
            this._handles.get(kind)?.grab_key_focus();
    }

    // ---- the pointer ----

    _move(event) {
        const d = this._drag;
        const [px, py] = event.get_coords();
        const [x, y] = [px - d.dx, py - d.dy];
        d.moved ||= Math.hypot(x - d.handle.x, y - d.handle.y) > 4;
        if (!d.moved)
            return Clutter.EVENT_STOP;
        this._put(d.handle, x, y);
        const card = this._w.cards.get(d.kind);
        card.actor.remove_all_transitions();
        card.actor.set_position(x, y);
        return Clutter.EVENT_STOP;
    }

    _drop() {
        const d = this._drag;
        this._drag = null;
        if (d.moved) {
            const {gx, gy, cols, rows, cell} = this._w.geometry;
            const col = Math.round((d.handle.x - gx) / cell), row = Math.round((d.handle.y - gy) / cell);
            if (!this._apply(place(this._w.wanted(), d.kind, col, row, cols, rows), 'No room there'))
                this._w.layout(true); // back where it was
            else
                this.sync();
        }
        return Clutter.EVENT_STOP;
    }

    // ---- the keyboard ----

    _key(event) {
        const sym = event.get_key_symbol();
        if (sym === Clutter.KEY_Escape) {
            this.stop();
            return Clutter.EVENT_STOP;
        }
        const focus = global.stage.key_focus;
        const focusables = [...this._handles.values(), ...this._bar.get_children().flatMap(function walk(a) {
            return a.can_focus ? [a] : a.get_children().flatMap(walk);
        })];
        if (sym === Clutter.KEY_Tab || sym === Clutter.KEY_ISO_Left_Tab) {
            const step = sym === Clutter.KEY_Tab ? 1 : -1;
            focusables[(focusables.indexOf(focus) + step + focusables.length) % focusables.length]?.grab_key_focus();
            return Clutter.EVENT_STOP;
        }
        const kind = focus?._kind;
        if (!kind || !this._handles.has(kind))
            return Clutter.EVENT_PROPAGATE;
        if (sym in ARROWS)
            this._nudge(kind, ...ARROWS[sym]);
        else if (BIGGER.includes(sym))
            this._size(kind, 1);
        else if (SMALLER.includes(sym))
            this._size(kind, -1);
        else if (REMOVE.includes(sym))
            this._remove(kind);
        else
            return Clutter.EVENT_PROPAGATE;
        return Clutter.EVENT_STOP;
    }
}
