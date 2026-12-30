// SPDX-License-Identifier: GPL-2.0-or-later
// The palette itself: a floating panel with an entry and a list. It knows nothing about where results come from.
//   new Palette(theme, {query(text) -> items, remote(text, add), activate(item, alt)})
// A modal grab is held from open() until close() starts, whatever happens in between.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, reduced, TIME} from '../../ui/motion.js';

const WIDTH = 640;
const PAGE = 6;
const SHOWN = 20; // rows; about nine fit, and each costs time on every key
const ICON = 28;
const LOW = 44; // no row is lower than this, see sp-command-row
const SETTLE = 500 * 1000; // us
const KEYS = '↑ ↓ choose · Enter opens · Esc closes';
const HINT = 'Type to search · = calculates · clip + space for the clipboard';

const label = (text, style_class, x_expand = false) => {
    const l = new St.Label({text, style_class, x_expand, y_align: Clutter.ActorAlign.CENTER});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
};

export class Palette {
    constructor(theme, source) {
        this._theme = theme;
        this._source = source;
        this._items = [];
        this._rows = []; // one for each item
        this._made = []; // and those kept for later: making a row costs far more than changing what it says
    }

    get isOpen() {
        return !!this._root;
    }

    get text() {
        return this._entry?.text ?? '';
    }

    open(text = '') {
        if (this._closing)
            this._drop(); // still fading out
        if (this._root) {
            this._entry.text = text;
            return;
        }
        try {
            this._build();
            this._grab = Main.pushModal(this._root, {actionMode: Shell.ActionMode.POPUP});
            if (this._grab.get_seat_state() !== Clutter.GrabState.ALL) {
                this.destroy();
                return;
            }
            this._focus = global.display.focus_window;
            this._entry.grab_key_focus();
            this._entry.text = text;
            this._changed();
            this._animate(true);
            Main.overview.connectObject('showing', () => this.close(false), this);
            Main.layoutManager.connectObject('monitors-changed', () => this.close(false), this);
        } catch (e) {
            this.destroy(); // a leaked grab would freeze the desktop
            throw e;
        }
    }

    // refocus: give the keyboard back to the window that had it
    close(refocus = true) {
        const root = this._root;
        if (!root || this._closing)
            return;
        this._closing = true;
        this._release();
        const focus = this._focus;
        this._focus = null;
        root.reactive = false;
        const done = () => this._drop();
        if (reduced())
            done();
        else
            this._animate(false, done);
        // one that went away or was minimised while the palette was open gets nothing
        if (refocus && focus && !focus.minimized && focus.get_workspace() && global.display.focus_window !== focus)
            Main.activateWindow(focus);
    }

    // at once and without animation, for disable() and for failures
    destroy() {
        this._release();
        this._drop();
    }

    _release() {
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this._source.cancel?.();
        if (this._grab) {
            const grab = this._grab;
            this._grab = null;
            try {
                Main.popModal(grab);
            } catch (e) {
                console.warn(`Spaces: command could not release its grab: ${e.message}`);
            }
        }
    }

    _drop() {
        this._later();
        this._root?.remove_all_transitions();
        this._backdrop?.destroy(); // first: it watches the parents of the panel, which are about to go
        this._backdrop = null;
        this._root?.destroy();
        this._root = this._panel = this._entry = this._scroll = this._list = this._message = this._footer = this._confirm = null;
        this._items = [];
        this._rows = [];
        this._made = [];
        this._closing = false;
    }

    _build() {
        const monitor = Main.layoutManager.currentMonitor;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const {scaleFactor: unit} = St.ThemeContext.get_for_stage(global.stage); // CSS does this by itself
        this._root = new St.Widget({name: 'sp-command', reactive: true, x: 0, y: 0, width: global.stage.width, height: global.stage.height, opacity: 0});
        this._root.connect('button-press-event', (actor, event) => {
            const [x, y] = event.get_coords();
            if (!this._panel?.get_transformed_extents().contains_point(new Graphene.Point({x, y})))
                this.close();
            return Clutter.EVENT_STOP;
        });
        this._root.connect('key-press-event', (_, event) => this._key(event));
        this._panel = new St.BoxLayout({
            style_class: 'sp-surface-raised sp-command-panel', vertical: true, reactive: true,
            width: Math.min(WIDTH * unit, area.width - 32 * unit), accessible_name: 'Command palette',
        });
        this._panel.set_position(area.x + Math.round((area.width - this._panel.width) / 2), area.y + Math.round(area.height * 0.15));
        this._panel.connect('button-press-event', () => {
            this._entry?.grab_key_focus(); // a click in the list must not take the keyboard away
            return Clutter.EVENT_PROPAGATE;
        });
        this._entry = new St.Entry({style_class: 'sp-entry sp-command-entry', hint_text: 'Search', can_focus: true, accessible_name: 'Search'});
        this._entry.clutter_text.connect('text-changed', () => this._changed());
        this._entry.clutter_text.connect('key-press-event', (_, event) => this._key(event));
        this._fit = Math.ceil(area.height * 0.5 / unit / LOW);
        this._scroll = new St.ScrollView({
            style_class: 'sp-command-scroll', hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true, clip_to_allocation: true, style: `max-height: ${Math.round(area.height * 0.5 / unit)}px;`,
        });
        this._list = new St.BoxLayout({vertical: true, accessible_role: Atk.Role.LIST, accessible_name: 'Results'});
        this._scroll.add_child(this._list);
        this._message = label('', 'sp-soft sp-command-message');
        this._footer = label(HINT, 'sp-small sp-command-footer');
        this._panel.add_child(this._entry);
        this._panel.add_child(this._scroll);
        this._panel.add_child(this._message);
        this._panel.add_child(this._footer);
        this._root.add_child(this._panel);
        Main.layoutManager.modalDialogGroup.add_child(this._root);
        this._backdrop = this._theme.backdrop(this._panel);
    }

    _animate(entering, done) {
        const root = this._root;
        if (!root)
            return;
        const time = reduced() ? 0 : entering ? TIME.quick : TIME.quick * 0.7;
        const mode = entering ? CURVE.enter : CURVE.leave;
        if (entering)
            this._panel.translation_y = -8;
        root.ease({opacity: entering ? 255 : 0, duration: time, mode});
        this._panel.ease({translation_y: entering ? 0 : -8, duration: time, mode, onComplete: done});
    }

    // ---- results

    _changed() {
        if (!this._root || this._confirm)
            return;
        const text = this._entry.text;
        this._items = this._source.query(text).slice(0, SHOWN);
        this._selected = null;
        this._alt = false;
        this._fill();
        this._source.remote?.(text, items => this._append(items));
    }

    _fill() {
        this._later();
        this._rows = this._items.slice(0, this._fit).map((item, i) => this._row(item, i));
        this._made.slice(this._rows.length).forEach(row => {
            row.hide();
            row._item = null;
        });
        this._after();
        if (this._rows.length < this._items.length) {
            this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                this._idle = 0;
                this._rest();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _later() {
        if (this._idle)
            GLib.source_remove(this._idle);
        this._idle = 0;
    }

    // the rows nobody sees before scrolling: after the letter is on the screen, or when they are needed
    _rest() {
        this._later();
        for (let i = this._rows.length; i < this._items.length; i++)
            this._rows.push(this._row(this._items[i], i));
    }

    // answers from outside come after what is already there, so nothing moves under the user's selection
    _append(items) {
        if (!this._root || this._confirm)
            return;
        this._rest();
        const known = new Set(this._items.map(i => i.id));
        for (const item of items) {
            if (this._items.length >= SHOWN)
                break;
            if (known.has(item.id))
                continue;
            this._items.push(item);
            this._rows.push(this._row(item, this._items.length - 1));
        }
        this._after();
    }

    _after() {
        const empty = !this._items.length;
        const query = this._entry.text.trim();
        this._scroll.visible = !empty;
        this._message.visible = empty && !!query;
        this._message.text = `Nothing matches “${query}”`;
        this._footer.text = this._items.length ? KEYS : HINT;
        if (this._selected === null || !this._items.some(i => i.id === this._selected))
            this._select(0);
        else
            this._select(this._items.findIndex(i => i.id === this._selected));
    }

    _row(item, index) {
        const row = this._made[index] ??= this._makeRow();
        const {subtitle} = item;
        row._item = item;
        row.accessible_name = `${item.title}${subtitle ? `, ${subtitle}` : ''}`;
        row.remove_style_pseudo_class('selected');
        row.get_first_child().opacity = 0;
        row._more.visible = false;
        row._own?.destroy();
        row._own = typeof item.icon === 'function' ? item.icon(ICON) : null;
        row._icon.visible = !row._own;
        if (row._own)
            row.insert_child_above(row._own, row._icon);
        else {
            // a search provider's maker returns null for a result without an icon
            const icon = typeof item.icon === 'function' ? null : item.icon;
            if (icon && typeof icon !== 'string')
                row._icon.gicon = icon;
            else
                row._icon.icon_name = icon || 'application-x-executable-symbolic';
        }
        row._title.text = item.title;
        for (const [part, text] of [[row._subtitle, subtitle], [row._from, item.source]]) {
            part.text = text || '';
            part.visible = !!text;
        }
        row.show();
        return row;
    }

    _makeRow() {
        const row = new St.BoxLayout({style_class: 'sp-row sp-command-row', reactive: true, accessible_role: Atk.Role.LIST_ITEM});
        row.add_child(new St.Widget({style_class: 'sp-lume sp-command-lume', y_align: Clutter.ActorAlign.CENTER, opacity: 0}));
        row._icon = new St.Icon({style_class: 'sp-command-icon', icon_size: ICON, y_align: Clutter.ActorAlign.CENTER});
        row.add_child(row._icon);
        const texts = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        row._title = label('', 'sp-text sp-command-title');
        row._subtitle = label('', 'sp-small');
        texts.add_child(row._title);
        texts.add_child(row._subtitle);
        row.add_child(texts);
        row._from = label('', 'sp-small sp-command-source');
        row.add_child(row._from);
        row._more = label('', 'sp-chip sp-command-chip');
        row.add_child(row._more);
        row.connect('motion-event', () => {
            if (row._item && this._selected !== row._item.id)
                this._select(this._items.indexOf(row._item));
            return Clutter.EVENT_PROPAGATE;
        });
        row.connect('button-release-event', (_, event) => {
            if (event.get_button() === Clutter.BUTTON_PRIMARY)
                this._activate(this._items.indexOf(row._item));
            return Clutter.EVENT_STOP;
        });
        this._list.add_child(row);
        return row;
    }

    _select(index) {
        if (index >= this._rows.length)
            this._rest();
        const old = this._rows.find(r => r.has_style_pseudo_class('selected'));
        const row = this._rows[index];
        if (old && old !== row) {
            old.remove_style_pseudo_class('selected');
            old.get_first_child().opacity = 0;
            old._more.visible = false;
        }
        if (!row) {
            this._selected = null;
            return;
        }
        const item = this._items[index];
        if (this._selected !== item.id)
            this._alt = false;
        this._selected = item.id;
        row.add_style_pseudo_class('selected');
        row.get_first_child().opacity = 255;
        const alt = item.alt;
        this._footer.text = alt ? `↑ ↓ choose · Enter opens · Tab: ${alt.label} · Esc closes` : KEYS;
        row._more.visible = !!alt;
        row._more.text = alt ? (this._alt ? `Enter: ${alt.label}` : `Tab: ${alt.label}`) : '';
        ensureActorVisibleInScrollView(this._scroll, row);
    }

    _move(step) {
        const n = this._items.length;
        if (n)
            this._select(Math.min(Math.max(this._items.findIndex(i => i.id === this._selected) + step, 0), n - 1));
    }

    // ---- keys and activation

    _key(event) {
        try {
            return this._handle(event);
        } catch (e) {
            console.warn(`Spaces: command failed on a key: ${e.message}`);
            this.close();
            return Clutter.EVENT_STOP;
        }
    }

    _handle(event) {
        if (this._entry.clutter_text.has_preedit()) // a word is being composed: every key is the input method's
            return Clutter.EVENT_PROPAGATE;
        const key = event.get_key_symbol();
        const at = this._items.findIndex(i => i.id === this._selected);
        if (key === Clutter.KEY_Escape) {
            if (this._confirm)
                this._cancelConfirm();
            else
                this.close();
            return Clutter.EVENT_STOP;
        }
        if (this._confirm)
            return this._confirmKey(key);
        const ctrl = event.get_state() & Clutter.ModifierType.CONTROL_MASK;
        if (ctrl && key >= Clutter.KEY_1 && key <= Clutter.KEY_9) {
            this._activate(key - Clutter.KEY_1);
            return Clutter.EVENT_STOP;
        }
        switch (key) {
        case Clutter.KEY_Up: case Clutter.KEY_KP_Up: this._move(-1); break;
        case Clutter.KEY_Down: case Clutter.KEY_KP_Down: this._move(1); break;
        case Clutter.KEY_Page_Up: case Clutter.KEY_KP_Page_Up: this._move(-PAGE); break;
        case Clutter.KEY_Page_Down: case Clutter.KEY_KP_Page_Down: this._move(PAGE); break;
        case Clutter.KEY_Home: case Clutter.KEY_KP_Home: this._select(0); break;
        case Clutter.KEY_End: case Clutter.KEY_KP_End: this._select(this._items.length - 1); break;
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter: case Clutter.KEY_ISO_Enter:
            this._activate(at, this._alt);
            break;
        case Clutter.KEY_Tab:
            if (this._items[at]?.alt) {
                this._alt = !this._alt;
                this._select(at);
            }
            break;
        case Clutter.KEY_ISO_Left_Tab: break;
        default: return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_STOP;
    }

    _activate(index, alt = false) {
        const item = this._items[index];
        if (!item)
            return;
        if (item.confirm && !alt)
            this._ask(item);
        else
            this._finish(item, alt);
    }

    _finish(item, alt) {
        this.close(!!item.refocus);
        this._source.activate(item, alt);
    }

    // The confirmation takes the place of the list. Cancel is what Enter does until the user chooses otherwise.
    _ask(item) {
        const {title, body, label: yes} = item.confirm;
        const asked = GLib.get_monotonic_time();
        this._confirm = {item, yes: false};
        this._entry.visible = this._scroll.visible = this._message.visible = false;
        const box = new St.BoxLayout({vertical: true, style_class: 'sp-command-confirm', accessible_role: Atk.Role.ALERT, accessible_name: title});
        box.add_child(label(title, 'sp-title'));
        box.add_child(label(body, 'sp-soft'));
        const buttons = new St.BoxLayout({style_class: 'sp-command-buttons', x_align: Clutter.ActorAlign.END});
        const make = (text, yesValue) => {
            const button = new St.Button({style_class: 'sp-button', label: text, reactive: true, accessible_name: text});
            button.connect('clicked', () => {
                if (!yesValue)
                    this._cancelConfirm();
                else if (GLib.get_monotonic_time() - asked > SETTLE) // else the second half of a double click on the row
                    this._finish(item, false);
            });
            buttons.add_child(button);
            return button;
        };
        this._confirm.no = make('Cancel', false);
        this._confirm.ok = make(yes, true);
        box.add_child(buttons);
        this._confirm.box = box;
        this._panel.insert_child_below(box, this._footer);
        this._footer.text = '← → choose · Enter confirms · Esc cancels';
        this._mark();
    }

    _mark() {
        const {yes, ok, no} = this._confirm;
        (yes ? ok : no).add_style_pseudo_class('focus');
        (yes ? no : ok).remove_style_pseudo_class('focus');
    }

    _confirmKey(key) {
        const c = this._confirm;
        switch (key) {
        case Clutter.KEY_Left: case Clutter.KEY_Right: case Clutter.KEY_Tab: case Clutter.KEY_ISO_Left_Tab:
            c.yes = !c.yes;
            this._mark();
            break;
        case Clutter.KEY_Return: case Clutter.KEY_KP_Enter: case Clutter.KEY_ISO_Enter:
            if (c.yes)
                this._finish(c.item, false);
            else
                this._cancelConfirm();
            break;
        default: break;
        }
        return Clutter.EVENT_STOP;
    }

    _cancelConfirm() {
        this._confirm.box.destroy();
        this._confirm = null;
        this._entry.visible = true;
        this._entry.grab_key_focus();
        this._after();
    }
}
