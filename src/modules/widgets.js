// SPDX-License-Identifier: GPL-2.0-or-later
// Widgets: a few calm cards on the desktop of the primary screen, below every window and above the wallpaper.
//
// Where they sit: in the Shell's own background group (the wallpaper's), as the last child, so they are above the wallpaper
// and below the windows without any stacking of our own. Overview, workspace switches and the backdrop clones of
// Glass see them like any other part of the desktop. GNOME puts new wallpapers in that group when screens change, so
// the group is checked to still have us on top.
//
// Quiet (J6): nothing runs for a widget that nobody can see. The module works out, from the windows' frames, which widgets
// are visible; those that are not are hidden and their timers stopped. In the overview, with a fullscreen window, and
// when windows cover everything, no timer runs and nothing is drawn. disable() runs when the screen locks.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BackgroundMenu} from 'resource:///org/gnome/shell/ui/backgroundMenu.js';

import {CELL, GAP, grid, KINDS, PAD, parseLayout, ports, resolve, serialize, sizeOf, units} from './widgets/logic.js';
import {Battery} from './widgets/battery.js';
import {scale} from './widgets/card.js';
import {Calendar, Clock} from './widgets/clock.js';
import {Edit} from './widgets/edit.js';
import {Media} from './widgets/media.js';
import {Reminders} from './widgets/reminders.js';
import {Services} from './widgets/services.js';
import {System} from './widgets/system.js';
import {Weather} from './widgets/weather.js';
import {uncovered} from './depth/maths.js';
import {TIME, CURVE} from '../ui/motion.js';

const FADED = 90; // opacity of the widgets while windows are open, when the user asked for that
const IGNORED = [Meta.WindowType.DESKTOP, Meta.WindowType.DOCK];

const MAKERS = {
    clock: (size, theme) => new Clock(size, theme),
    calendar: (size, theme) => new Calendar(size, theme),
    battery: (size, theme) => new Battery(size, theme),
    media: (size, theme) => new Media(size, theme),
    system: (size, theme) => new System(size, theme),
    weather: (size, theme) => new Weather(size, theme),
    reminders: (size, theme) => new Reminders(size, theme),
    services: (size, theme, settings) => new Services(size, theme, {
        units: units(settings.get_strv('units')), ports: ports(settings.get_value('ports').deepUnpack()),
    }),
};

export class Widgets {
    constructor(context) {
        this._context = context;
    }

    enable() {
        const group = Main.layoutManager._backgroundGroup;
        if (!group)
            throw new Error('this GNOME Shell has no background group');
        this._settings = this._context.settings('widgets');
        this.theme = this._context.theme;
        this.cards = new Map(); // kind -> Card
        this.root = new Clutter.Actor({name: 'spaces-widgets', reactive: false});
        group.add_child(this.root);
        this._edit = new Edit(this);
        group.connectObject('child-added', () => this._raise(), this);

        this._settings.connectObject(
            'changed::layout', () => this._reload(),
            'changed::weather', () => this._reload(),
            'changed::units', () => this._reload(),
            'changed::ports', () => this._reload(),
            'changed::fade', () => this._queue(),
            'changed::edit-request', () => this._request(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this.layout(), this);
        // cards are sized in pixels: another scale means new cards
        St.ThemeContext.get_for_stage(global.stage).connectObject('notify::scale-factor', () => {
            this.cards.forEach(card => card.destroy());
            this.cards.clear();
            this._reload();
        }, this);
        global.display.connectObject(
            'window-created', (_d, window) => this._follow(window),
            'restacked', () => this._queue(),
            'in-fullscreen-changed', () => this._queue(),
            'workareas-changed', () => this.layout(), this);
        global.workspace_manager.connectObject('active-workspace-changed', () => this._queue(),
            'showing-desktop-changed', () => this._queue(), this);
        Main.overview.connectObject('showing', () => this._check(), 'hidden', () => this._check(), this);
        global.display.list_all_windows().forEach(window => this._follow(window));

        Main.wm.addKeybinding('edit-shortcut', this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, Shell.ActionMode.NORMAL | Shell.ActionMode.POPUP,
            () => this.edit(!this._edit.active));
        this._menu();
        this._reload();
        this._request();
    }

    disable() {
        this._settings?.disconnectObject(this);
        this._edit?.stop();
        Main.wm.removeKeybinding('edit-shortcut');
        this._injections?.clear();
        this._items?.forEach((menu, item) => item.destroy());
        if (this._idle)
            GLib.source_remove(this._idle);
        this._idle = 0;
        Main.layoutManager._backgroundGroup?.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        St.ThemeContext.get_for_stage(global.stage).disconnectObject(this);
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        global.display.list_all_windows().forEach(window => window.disconnectObject(this));
        this.cards?.forEach(card => card.destroy());
        this.root?.destroy();
        this.cards = this.root = this._edit = this._settings = this._injections = this._items = null;
    }

    // ---- the layout ----

    // the stored entries, and those that are shown now (no Weather while it is off)
    entries() {
        return parseLayout(this._settings.get_string('layout'));
    }

    wanted() {
        return this.entries().filter(e => this._allowed(e.kind));
    }

    _allowed(kind) {
        return kind !== 'weather' || this._settings.get_boolean('weather');
    }

    // kinds that are not on the desktop yet
    addable() {
        const have = new Set(this.wanted().map(e => e.kind));
        return Object.keys(KINDS).filter(kind => !have.has(kind) && this._allowed(kind));
    }

    save(wanted) {
        const hidden = this.entries().filter(e => !this._allowed(e.kind) && !wanted.some(w => w.kind === e.kind));
        this._settings.set_string('layout', serialize([...wanted, ...hidden]));
    }

    _servicesKey() {
        return JSON.stringify([this._settings.get_strv('units'), this._settings.get_value('ports').deepUnpack()]);
    }

    _reload() {
        const wanted = this.wanted();
        const key = this._servicesKey();
        for (const [kind, card] of this.cards) {
            const entry = wanted.find(e => e.kind === kind);
            if (!entry || entry.size !== card.size || (kind === 'services' && card.key !== key)) {
                card.destroy();
                this.cards.delete(kind);
            }
        }
        for (const {kind, size} of wanted) {
            if (this.cards.has(kind))
                continue;
            try {
                const card = MAKERS[kind](size, this.theme, this._settings);
                card.key = key;
                card.placed = false;
                this.root.add_child(card.actor);
                this.cards.set(kind, card);
            } catch (e) {
                logError(e, `Spaces: the ${kind} widget could not start`);
            }
        }
        this.layout();
    }

    // Where each card goes on this screen. The stored layout is never changed by this.
    layout(animate = false) {
        if (!this.cards)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) {
            this.cards.forEach(card => (card.placed = false));
            this._check();
            return;
        }
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const k = scale(); // the grid is in logical pixels, the stage in real ones
        const {cols, rows} = grid(area.width / k, area.height / k);
        const gx = area.x + (PAD + Math.floor((area.width / k - 2 * PAD - cols * CELL) / 2)) * k;
        const gy = area.y + (PAD + Math.floor((area.height / k - 2 * PAD - rows * CELL) / 2)) * k;
        const cell = CELL * k;
        this.geometry = {monitor, gx, gy, cols, rows, cell, k};
        const cellPx = CELL * k;
        const cells = resolve(this.wanted().filter(e => this.cards.has(e.kind)), cols, rows);
        for (const [kind, card] of this.cards) {
            const cell = cells.get(kind) ?? null;
            card.placed = !!cell;
            card.cell = cell;
            if (!cell)
                continue;
            card.target = {x: gx + cell.col * cellPx + GAP / 2 * k, y: gy + cell.row * cellPx + GAP / 2 * k};
            card.rect = {x: card.target.x, y: card.target.y, width: card.actor.width, height: card.actor.height};
            if (animate && card.seen)
                card.actor.ease({...card.target, duration: TIME.normal, mode: CURVE.move});
            else
                card.actor.set_position(card.target.x, card.target.y);
        }
        this._edit?.sync();
        this._check();
    }

    _raise() {
        const group = Main.layoutManager._backgroundGroup;
        if (this.root.get_parent() === group && group.get_last_child() !== this.root)
            group.set_child_above_sibling(this.root, null);
    }

    // ---- quiet: only what can be seen runs ----

    _follow(window) {
        window.connectObject('position-changed', () => this._queue(), 'size-changed', () => this._queue(),
            'notify::minimized', () => this._queue(), 'shown', () => this._queue(), 'workspace-changed', () => this._queue(),
            'unmanaged', () => this._queue(), this);
        this._queue();
    }

    _queue() {
        this._idle ||= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idle = 0;
            this._check();
            return GLib.SOURCE_REMOVE;
        });
    }

    // frames of the windows that can hide a widget now
    _frames() {
        const active = global.workspace_manager.get_active_workspace();
        return active.list_windows().filter(window => !window.minimized && !window.is_hidden() && !window.is_override_redirect() &&
            !IGNORED.includes(window.window_type) && !(window.skip_taskbar && !window.get_transient_for()) && !window.customJS_ding)
            .map(window => window.get_frame_rect());
    }

    _check() {
        if (!this.cards)
            return;
        const editing = this._edit.active;
        const monitor = Main.layoutManager.primaryMonitor;
        const blocked = !editing && (Main.overview.visible || !monitor || monitor.inFullscreen);
        const frames = blocked || editing ? [] : this._frames();
        let any = false;
        for (const card of this.cards.values()) {
            const seen = !!card.placed && (editing || (!blocked && uncovered(card.rect, frames) > 0));
            card.setSeen(seen);
            any ||= seen;
        }
        this.root.visible = any;
        // fading is only about opacity: while any window is open on this screen
        const open = frames.some(f => f.x < monitor.x + monitor.width && f.x + f.width > monitor.x &&
            f.y < monitor.y + monitor.height && f.y + f.height > monitor.y);
        const opacity = open && this._settings.get_boolean('fade') ? FADED : 255;
        if (this.root.opacity !== opacity)
            this.root.ease({opacity, duration: TIME.slow, mode: CURVE.move});
    }

    // ---- edit mode: from preferences, the desktop menu and a shortcut ----

    edit(on = true) {
        if (!on) {
            this._edit.stop();
            return;
        }
        if (this._edit.active || !this.geometry)
            return;
        Main.overview.hide();
        this._edit.start(() => this._check());
        this._check();
    }

    _request() {
        if (!this._settings.get_boolean('edit-request'))
            return;
        this._settings.set_boolean('edit-request', false);
        this.edit();
    }

    // one item in GNOME's own desktop menu, added when the menu opens and taken away with the module
    _menu() {
        this._items = new Map(); // item -> menu
        this._injections = new InjectionManager();
        const widgets = this;
        this._injections.overrideMethod(BackgroundMenu.prototype, 'open', original => function (...args) {
            if (!this._spacesWidgets) {
                const item = this.addAction('Edit desktop widgets', () => widgets.edit());
                this._spacesWidgets = item;
                widgets._items.set(item, this);
                item.connectObject('destroy', () => {
                    this._spacesWidgets = null;
                    widgets._items?.delete(item);
                }, widgets);
            }
            return original.apply(this, args);
        });
    }
}
