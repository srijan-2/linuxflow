// SPDX-License-Identifier: GPL-2.0-or-later
// All windows of one app, from every workspace, to pick from. An overlay of its own rather than GNOME's
// overview with a filter: that one is built per workspace, so windows from others cannot be in it.
// Nothing real is touched: it is drawn over the desktop from clones, and closing it uncovers what was there.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';
import {arrange, matches, vertical} from './logic.js';

const DIM = 0.45; // brightness of the wallpaper behind the cards
const PADDING = 8, GAP = 16, MARGIN = 24, MIN_WIDTH = 150, MAX_SCALE = 0.8;

export class AppOverview {
    constructor(workspaces, theme) {
        this._workspaces = workspaces;
        this._theme = theme;
        this._tiles = []; // {window, preview, layout, card, button, title}, by workspace
    }

    // returns false if there is no app to show
    toggle() {
        if (this._grab) {
            this.close();
            return true;
        }
        if (Main.actionMode !== Shell.ActionMode.NORMAL)
            return true; // some other menu or dialog has the keyboard
        // pressed again while still closing: turn round where it is
        if (!this._actor)
            this._app = Shell.WindowTracker.get_default().focus_app;
        if (!this._app || !this._windows().length)
            return false;
        try {
            this._open();
        } catch (e) {
            this.destroy(); // a leaked grab would freeze the desktop
            throw e;
        }
        return true;
    }

    destroy() {
        this._release();
        this._app?.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this._backgrounds?.forEach(b => b.destroy());
        this._actor?.destroy();
        this._actor = this._backgrounds = this._app = null;
        this._tiles = [];
    }

    _release() {
        if (this._grab)
            Main.popModal(this._grab);
        this._grab = null;
    }

    _windows() {
        return this._app.get_windows()
            .filter(w => !w.skip_taskbar && w.get_workspace() && w.get_compositor_private() && w.get_frame_rect().width)
            .sort((a, b) => a.get_workspace().index() - b.get_workspace().index() ||
                a.get_stable_sequence() - b.get_stable_sequence());
    }

    _open() {
        const first = !this._actor;
        if (first)
            this._build();
        Shell.util_set_hidden_from_pick(this._actor, false);
        this._query = '';
        this._closing = false;
        this._grab = Main.pushModal(this._actor, {actionMode: Shell.ActionMode.POPUP});
        this._sync();
        (this._tiles.find(t => t.window === global.display.focus_window) ?? this._tiles[0]).button.grab_key_focus();
        this._dim(DIM);
        this._others.forEach(clone => clone.ease({opacity: 0, duration: TIME.normal, mode: CURVE.leave}));
        this._header.ease({opacity: 255, translation_y: 0, duration: TIME.slow, mode: CURVE.enter});
    }

    // picked: the window to go to; without one everything goes back to where it was
    close(picked = null) {
        if (!this._grab)
            return;
        this._closing = true;
        this._release();
        Shell.util_set_hidden_from_pick(this._actor, true);
        if (picked) {
            const before = global.workspace_manager.get_active_workspace();
            // first, or GNOME's workspace animation trips over a window that shows up half way
            if (picked.minimized)
                picked.unminimize();
            Main.activateWindow(picked);
            if (global.workspace_manager.get_active_workspace() !== before)
                this._cloneOthers(0);
            const tile = this._tiles.find(t => t.window === picked);
            this._stage.set_child_above_sibling(tile.preview, null);
        }
        this._others.forEach(clone => clone.ease({opacity: 255, duration: TIME.normal, mode: CURVE.enter}));
        this._header.ease({opacity: 0, translation_y: -8, duration: TIME.quick, mode: CURVE.leave});
        for (const tile of this._tiles) {
            tile.card.ease({opacity: 0, duration: TIME.quick, mode: CURVE.leave});
            this._fly(tile.preview, this._home(tile), this._here(tile.window) ? 255 : 0);
        }
        this._dim(1, () => this.destroy());
    }

    _build() {
        const monitor = Main.layoutManager.monitors[global.display.focus_window?.get_monitor() ?? -1] ??
            Main.layoutManager.primaryMonitor;
        this._monitor = monitor;
        this._actor = new St.Widget({
            reactive: true, accessible_role: Atk.Role.LIST, accessible_name: `Windows of ${this._app.get_name()}`,
        });
        this._actor.add_constraint(new Clutter.BindConstraint({source: global.stage, coordinate: Clutter.BindCoordinate.ALL}));
        const wallpaper = new Clutter.Actor();
        this._actor.add_child(wallpaper);
        this._backgrounds = Main.layoutManager.monitors.map(m =>
            new Background.BackgroundManager({container: wallpaper, monitorIndex: m.index, vignette: true}));
        this._backgrounds.forEach(b => b.backgroundActor.content.set({brightness: 1, vignette_sharpness: 0}));

        this._otherLayer = new Clutter.Actor();
        this._cards = new Clutter.Actor();
        this._stage = new Clutter.Actor(); // previews, above all cards
        [this._otherLayer, this._cards, this._stage].forEach(layer => this._actor.add_child(layer));
        this._cloneOthers(255);

        this._header = new St.BoxLayout({style_class: 'sp-surface sp-flow-header', opacity: 0, translation_y: -8});
        this._header.add_child(this._app.create_icon_texture(24));
        this._header.add_child(new St.Label({
            style_class: 'sp-title', text: this._app.get_name(), y_align: Clutter.ActorAlign.CENTER,
        }));
        this._status = new St.Label({style_class: 'sp-soft', y_align: Clutter.ActorAlign.CENTER});
        this._header.add_child(this._status);
        this._actor.add_child(this._header);
        this._theme?.backdrop(this._header, wallpaper);

        // like GNOME's workspace animation: over the windows, under the panel and dock
        Main.layoutManager.uiGroup.insert_child_above(this._actor, global.window_group);
        this._actor.connect('button-press-event', (_, event) => {
            if (global.stage.get_event_actor(event) === this._actor)
                this.close();
            return Clutter.EVENT_STOP;
        });
        this._actor.connect('touch-event', (_, event) => {
            if (event.type() === Clutter.EventType.TOUCH_END && global.stage.get_event_actor(event) === this._actor)
                this.close();
            return Clutter.EVENT_STOP;
        });
        this._actor.connect('key-press-event', (_, event) => this._onKey(event));
        const update = () => this._closing || this._sync();
        this._app.connectObject('windows-changed', update, this);
        global.window_manager.connectObject('map', update, this); // a new window has no size before that
        Main.overview.connectObject('showing', () => this.destroy(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this.destroy(), this);
    }

    _here(window) {
        return !window.minimized && window.located_on_workspace(global.workspace_manager.get_active_workspace());
    }

    // everything else on the active workspace, to fade away and back
    _cloneOthers(opacity) {
        this._otherLayer.destroy_all_children();
        this._others = global.get_window_actors()
            .filter(a => this._here(a.meta_window) && !this._windows().includes(a.meta_window))
            .map(source => new Clutter.Clone({source, x: source.x, y: source.y, opacity}));
        this._others.forEach(clone => this._otherLayer.add_child(clone));
    }

    _dim(brightness, onComplete) {
        this._backgrounds.forEach((b, i, all) => b.backgroundActor.ease_property('@content.brightness', brightness,
            {duration: TIME.slow, mode: CURVE.enter, onComplete: i === all.length - 1 ? onComplete : undefined}));
    }

    // brings the tiles in line with the app's windows and the filter, and moves everything into place
    _sync() {
        const windows = this._windows();
        for (const tile of this._tiles.filter(t => !windows.includes(t.window))) {
            tile.card.destroy();
            tile.preview.destroy();
        }
        const focused = this._tiles.findIndex(t => t.button.has_key_focus?.());
        this._tiles = windows.map(w => this._tiles.find(t => t.window === w) ?? this._makeTile(w));
        if (!windows.length) {
            this.close();
            return;
        }

        const shown = this._tiles.filter(t => !this._query || matches(this._label(t.window), this._query));
        const area = Main.layoutManager.getWorkAreaForMonitor(this._monitor.index);
        const {scaleFactor: k} = St.ThemeContext.get_for_stage(global.stage);
        this._status.text = this._query ? `“${this._query}” · ${shown.length} of ${windows.length}`
            : `${windows.length} ${windows.length === 1 ? 'window' : 'windows'}${windows.length > 1 ? ' · type to filter' : ''}`;
        const [, , headerWidth, headerHeight] = this._header.get_preferred_size();
        this._header.set_position(Math.round(area.x + (area.width - headerWidth) / 2), area.y + MARGIN * k);

        const top = area.y + 2 * MARGIN * k + headerHeight;
        const caption = Math.max(...this._tiles.map(t => t.caption.get_preferred_height(-1)[1]));
        const rects = arrange(shown.map(t => ({width: t.box.width, height: t.box.height})), {
            x: area.x + MARGIN * k, y: top,
            width: area.width - 2 * MARGIN * k, height: area.y + area.height - top - MARGIN * k,
        }, {gap: GAP * k, padding: PADDING * k, caption, minWidth: MIN_WIDTH * k, maxScale: MAX_SCALE});

        const active = global.workspace_manager.get_active_workspace();
        for (const tile of this._tiles) {
            tile.mark.visible = tile.window.located_on_workspace(active); // may have changed since the tile was made
            const rect = tile.rect = rects[shown.indexOf(tile)];
            tile.button.reactive = tile.button.can_focus = !!rect;
            if (!rect) {
                tile.card.ease({opacity: 0, duration: TIME.quick, mode: CURVE.leave});
                tile.preview.ease({opacity: 0, duration: TIME.quick, mode: CURVE.leave});
                continue;
            }
            this._fly(tile.preview, rect, 255);
            const width = Math.max(rect.width, MIN_WIDTH * k) + 2 * PADDING * k;
            const card = {
                x: Math.round(rect.x + (rect.width - width) / 2), y: rect.y - PADDING * k,
                width, height: rect.height + 2 * PADDING * k + caption,
            };
            if (!tile.card.opacity)
                tile.card.set(card);
            tile.card.ease({...card, opacity: 255, duration: TIME.slow, mode: CURVE.enter});
        }
        this._shown = shown;
        if (this._grab && !shown.some(t => t.button === global.stage.get_key_focus()))
            (shown[Math.max(0, Math.min(focused, shown.length - 1))]?.button ?? this._actor).grab_key_focus();
    }

    _makeTile(window) {
        const layout = new Shell.WindowPreviewLayout();
        const preview = new Clutter.Actor({layout_manager: layout});
        layout.add_window(window);
        window.foreach_transient(child => {
            if (child.is_attached_dialog())
                layout.add_window(child);
            return true;
        });
        const {x1, y1} = layout.bounding_box;
        const box = {x: x1, y: y1, width: layout.bounding_box.get_width(), height: layout.bounding_box.get_height()};
        const here = this._here(window);
        const tile = {window, preview, layout, box};
        preview.set({...this._home(tile), opacity: here ? 255 : 0});

        const text = this._label(window);
        const line = (style_class, string) => {
            const label = new St.Label({style_class, text: string, x_align: Clutter.ActorAlign.START});
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            return label;
        };
        const where = new St.BoxLayout({style_class: 'sp-flow-where'});
        const mark = new St.Widget({style_class: 'sp-lume sp-flow-here', y_align: Clutter.ActorAlign.CENTER});
        where.add_child(mark);
        where.add_child(line('sp-small', this._place(window)));
        const caption = new St.BoxLayout({
            style_class: 'sp-flow-caption', vertical: true, x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.END,
        });
        caption.add_child(line('sp-text', window.title || this._app.get_name()));
        caption.add_child(where);
        const button = new St.Button({
            style_class: 'sp-button sp-flow-card', child: caption, can_focus: true, x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.FILL,
            accessible_name: text,
        });
        const card = new St.Bin({style_class: 'sp-surface-low', child: button, opacity: 0});
        button.connect('clicked', () => this.close(window));
        button.connect('key-press-event', (_, event) => this._onKey(event));

        this._cards.add_child(card);
        this._stage.add_child(preview);
        return Object.assign(tile, {card, button, caption, mark});
    }

    _place(window) {
        return window.is_on_all_workspaces() ? 'All workspaces' : this._workspaces.nameOf(window.get_workspace()) ?? '';
    }

    _label(window) {
        return `${window.title || this._app.get_name()}, ${this._place(window)}`;
    }

    // Where a window really is. Those on other workspaces come from the side their workspace is on.
    _home({window, box}) {
        const manager = global.workspace_manager;
        const side = window.is_on_all_workspaces() ? 0
            : Math.sign(window.get_workspace().index() - manager.get_active_workspace_index());
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        return {...box, x: box.x + side * (rtl ? -1 : 1) * this._monitor.width};
    }

    // From wherever the preview is on screen now, even half way, to a new place. The size is set at once and
    // the movement is only a transform, so nothing is laid out again on the way.
    _fly(preview, to, opacity) {
        const [x, y, width] = [preview.x + preview.translation_x, preview.y + preview.translation_y,
            preview.width * preview.scale_x];
        preview.remove_all_transitions();
        const scale = width / to.width;
        preview.set({
            x: to.x, y: to.y, width: to.width, height: to.height,
            translation_x: x - to.x, translation_y: y - to.y, scale_x: scale, scale_y: scale,
        });
        preview.ease({
            translation_x: 0, translation_y: 0, scale_x: 1, scale_y: 1, opacity, duration: TIME.slow, mode: CURVE.enter,
        });
    }

    // shortcut: letters are taken one by one, so no input methods; use an St.Entry if that is missed
    _onKey(event) {
        const symbol = event.get_key_symbol();
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        const i = this._shown.findIndex(t => t.button === global.stage.get_key_focus());
        const focus = j => this._shown[j]?.button.grab_key_focus();
        const last = this._shown.length - 1;
        const shift = event.get_state() & Clutter.ModifierType.SHIFT_MASK;
        const character = String.fromCodePoint(Clutter.keysym_to_unicode(symbol) || 0);

        if (symbol === Clutter.KEY_Escape) {
            if (this._query)
                this._filter('');
            else
                this.close();
        } else if (symbol === Clutter.KEY_Return || symbol === Clutter.KEY_KP_Enter) {
            if (i >= 0)
                this.close(this._shown[i].window);
        } else if (symbol === Clutter.KEY_Left || symbol === Clutter.KEY_Right) {
            focus(Math.max(0, Math.min(last, i + (symbol === Clutter.KEY_Right !== rtl ? 1 : -1))));
        } else if (symbol === Clutter.KEY_Up || symbol === Clutter.KEY_Down) {
            focus(vertical(this._shown.map(t => t.rect), i, symbol === Clutter.KEY_Down ? 1 : -1));
        } else if (symbol === Clutter.KEY_Tab || symbol === Clutter.KEY_ISO_Left_Tab) {
            focus((i + (shift ? last : 1)) % (last + 1));
        } else if (symbol === Clutter.KEY_Home || symbol === Clutter.KEY_End) {
            focus(symbol === Clutter.KEY_End ? last : 0);
        } else if (symbol === Clutter.KEY_BackSpace) {
            this._filter([...this._query].slice(0, -1).join(''));
        } else if (/[^\p{C}]/u.test(character) && !(event.get_state() &
            (Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.MOD4_MASK)) &&
            (this._query || character !== ' ')) {
            this._filter(this._query + character);
        } else {
            return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_STOP;
    }

    _filter(query) {
        if (query === this._query)
            return;
        this._query = query;
        this._sync();
    }
}
