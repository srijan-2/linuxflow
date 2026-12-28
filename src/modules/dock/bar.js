// SPDX-License-Identifier: GPL-2.0-or-later
// The dock on screen: which icons, where, how large, when it is there and what a click does.
//
// Everything is laid out once per change of its contents. Magnifying, making room and sliding only change scale and
// translation. Lengths along the bar are measured from its middle.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import {AppMenu} from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {CURVE, TIME} from '../../ui/motion.js';
import {Badges} from './badges.js';
import {Item} from './item.js';
import {centres, GAP, INNER, keepOrder, lens, metrics, OUTER} from './logic.js';
import {Previews} from './previews.js';
import {Edge, Windows} from './surroundings.js';

const TIP = 350, PREVIEW = 700, LINGER = 300, REVEAL = 900; // ms
const SHADOW = 80; // px around the bar that its shadow may need
const SIDE = {bottom: St.Side.BOTTOM, left: St.Side.LEFT, right: St.Side.RIGHT};
const OPEN = { // where the pointer may still go when it is at that edge
    bottom: Meta.BarrierDirection.NEGATIVE_Y, left: Meta.BarrierDirection.POSITIVE_X, right: Meta.BarrierDirection.NEGATIVE_X,
};
const GRID = 'app-grid';

const tracker = () => Shell.WindowTracker.get_default();
const favorites = () => AppFavorites.getAppFavorites();
const windowsOf = app => app.get_windows().filter(w => !w.skip_taskbar);
const isHere = window => window.located_on_workspace(global.workspace_manager.get_active_workspace());

export class Bar {
    constructor(context, settings) {
        this._context = context;
        this._settings = settings;
        this._items = new Map(); // id -> Item, in no order
        this._parts = []; // {actor, at, from}, from left to right or top to bottom
        this._order = []; // ids of the apps that are not pinned, as they came
        this._timers = new Map();
        this._shown = false;
        this._build();
        this._listen();
        this._relayout();
    }

    _build() {
        const {theme, workspaces} = this._context;
        const side = this._side = this._settings.get_string('position');
        const vertical = this._vertical = side !== 'bottom';
        this._along = vertical ? 'translation_y' : 'translation_x';
        this._across = vertical ? 'translation_x' : 'translation_y';
        this._outward = side === 'left' ? -1 : 1;

        // covers the primary screen, so nothing slides over to the next one; GNOME hides it in fullscreen
        this._root = new St.Widget({name: 'sp-dock', clip_to_allocation: true, accessible_role: Atk.Role.TOOL_BAR, accessible_name: 'Dock'});
        Main.layoutManager.addChrome(this._root, {trackFullscreen: true, affectsInputRegion: false});
        this._slider = new St.Widget({visible: false});
        this._root.add_child(this._slider);

        // The surface grows at both ends without being stretched or laid out again: two long pieces that slide apart
        // behind windows that end in the middle.
        this._shape = new St.Widget({
            style_class: 'sp-surface', pivot_point: new Graphene.Point({x: 0.5, y: 0.5}),
            style: 'background-color: transparent; border-color: transparent; box-shadow: none;',
        });
        this._slider.add_child(this._shape);
        theme.backdrop(this._shape);
        this._ends = [-1, 1].map(sign => {
            const window = new Clutter.Actor({clip_to_allocation: true});
            const piece = new St.Widget({style_class: 'sp-surface'});
            window.add_child(piece);
            this._slider.add_child(window);
            return {sign, window, piece};
        });

        // reaches the screen edge, so there is no gap to miss an icon by
        this._hit = new St.Widget({reactive: true, track_hover: true});
        this._hit._delegate = {
            handleDragOver: (source, _actor, x, y) => this._onDragOver(source, vertical ? y : x),
            acceptDrop: source => this._onDrop(source),
        };
        this._slider.add_child(this._hit);
        this._separator = new St.Widget({style_class: 'sp-separator', visible: false});
        this._hit.add_child(this._separator);

        this._tip = new St.Label({style_class: 'sp-surface-low sp-dock-tip', visible: false});
        this._root.add_child(this._tip);
        this._previews = new Previews({
            parent: this._root, theme, workspaces, vertical,
            anchor: (actor, item) => this._anchor(actor, item),
            away: {[this._across]: 10 * this._outward},
            changed: () => this._onHover(),
            back: item => item.button.grab_key_focus(),
        });

        // 0 to 1: how far the lens is in, and how far the parts are on the way to their new places
        this._zoom = new St.Adjustment({actor: this._root, lower: 0, upper: 1});
        this._move = new St.Adjustment({actor: this._root, lower: 0, upper: 1, value: 1});
        this._zoom.connect('notify::value', () => this._draw());
        this._move.connect('notify::value', () => this._draw());
        this._pointer = 0;

        this._hit.connect('notify::hover', () => this._onHover());
        const point = (_, event) => {
            const [x, y] = event.get_coords();
            this._point(vertical ? y - this._root.y : x - this._root.x);
            return Clutter.EVENT_PROPAGATE;
        };
        this._hit.connect('enter-event', point);
        this._hit.connect('motion-event', point);
        this._hit.connect('key-press-event', (_, event) => this._onKey(event));

        // in Ctrl+Alt+Tab also while it is hidden, but not in the overview, which has GNOME's own dash
        this._present = new Clutter.Actor();
        this._root.add_child(this._present);
        Main.ctrlAltTabManager.addGroup(this._root, 'Dock', 'view-app-grid-symbolic', {
            proxy: this._present, focusCallback: () => this.focus(),
        });
        this._menus = new PopupMenu.PopupMenuManager(this._root);
    }

    _listen() {
        const list = () => this._queue('list');
        const layout = () => this._queue('layout');
        this._windows = new Windows(() => this._queue(), list);
        this._badges = new Badges(list);
        Shell.AppSystem.get_default().connectObject('app-state-changed', (_, app) => {
            if (app.state === Shell.AppState.STARTING)
                this._starting = app;
            list();
        }, 'installed-changed', layout, this);
        tracker().connectObject('notify::focus-app', list, 'tracked-windows-changed', list, this);
        favorites().connectObject('changed', list, this);
        global.workspace_manager.connectObject('active-workspace-changed', () => {
            this._previews.close();
            list();
        }, this);
        global.display.connectObject('in-fullscreen-changed', () => this._queue(), this);
        global.stage.connectObject('notify::key-focus', () => this._onKeyFocus(), this);
        Main.layoutManager.connectObject('monitors-changed', layout, this);
        Main.layoutManager.panelBox.connectObject('notify::allocation', layout, this);
        St.ThemeContext.get_for_stage(global.stage).connectObject('notify::scale-factor', layout, this);
        St.TextureCache.get_default().connectObject('icon-theme-changed', layout, this);
        this._context.theme.connectObject('changed', () => this._items.forEach(item => {
            item.paint();
            item._layProgress();
        }), this);
        Main.overview.connectObject('showing', () => this._onOverview(true), 'hiding', () => this._onOverview(false), this);
        this._overview = Main.overview.visible;
        this._present.visible = !this._overview;
        for (const key of ['icon-size', 'magnification', 'visibility', 'this-workspace'])
            this._settings.connectObject(`changed::${key}`, layout, this);
    }

    destroy() {
        if (this._later)
            global.compositor.get_laters().remove(this._later);
        this._later = 0;
        this._gone = true;
        for (const id of this._timers.values())
            GLib.source_remove(id);
        this._timers.clear();
        for (const object of [Shell.AppSystem.get_default(), tracker(), favorites(), global.workspace_manager, global.display,
            global.stage, Main.layoutManager, Main.layoutManager.panelBox, St.ThemeContext.get_for_stage(global.stage),
            St.TextureCache.get_default(), this._context.theme, Main.overview, this._settings])
            object.disconnectObject(this);
        this._windows?.destroy();
        this._badges?.destroy();
        this._edge?.destroy();
        this._strut?.destroy();
        global.display.list_all_windows().forEach(window => window.set_icon_geometry(null));
        this._items.forEach(item => item.menu?.destroy());
        this._previews?.destroy();
        this._zoom?.remove_transition('value');
        this._move?.remove_transition('value');
        this._root?.destroy(); // cancels a drag, too
    }

    // --- what is in it

    // once per frame at most. what: 'layout' everything, 'list' the icons, nothing: only whether a window is in the way
    _queue(what) {
        if (what)
            this._todo = this._todo === 'layout' ? 'layout' : what;
        this._later ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._later = 0;
            const todo = this._todo;
            this._todo = null;
            if (todo === 'layout')
                this._relayout();
            else if (todo === 'list')
                this._refresh();
            else
                this._sync();
            return false;
        });
    }

    _relayout() {
        this._metrics = null; // every icon is drawn again
        const {primaryMonitor: monitor, panelBox} = Main.layoutManager;
        if (!monitor)
            return;
        this._root.set_position(monitor.x, monitor.y);
        this._root.set_size(monitor.width, monitor.height);
        const top = this._vertical ? Math.max(0, panelBox.y + panelBox.height - monitor.y) : 0;
        this._room = (this._vertical ? monitor.height : monitor.width) - top;
        this._middle = top + Math.round(this._room / 2);
        this._refresh();
    }

    // Puts a box, given along and across the bar, on an actor. across: from the inner edge of the bar
    _put(actor, along, across, length, thickness) {
        const outer = this._side === 'left' ? this._depth - across - thickness : this._start + across;
        actor.set(this._vertical
            ? {x: outer, y: along, width: thickness, height: length}
            : {x: along, y: outer, width: length, height: thickness});
    }

    _refresh() {
        if (!this._root.width)
            return;
        const own = this._settings.get_boolean('this-workspace');
        this._visible = app => windowsOf(app).filter(w => !own || isHere(w));
        const pinned = favorites().getFavorites();
        const running = Shell.AppSystem.get_default().get_running().filter(app =>
            !pinned.includes(app) && (this._visible(app).length || app.state === Shell.AppState.STARTING));
        const apps = new Map([...pinned, ...running].map(app => [app.get_id(), app]));
        this._order = keepOrder(this._order, running.map(app => app.get_id()));

        let first = pinned.map(app => app.get_id()), rest = this._order;
        if (this._drop) { // show how it would be
            const {id} = this._drag;
            [first, rest] = [first.filter(i => i !== id), rest.filter(i => i !== id)];
            first.splice(this._drop.at, 0, id);
        }

        const {scaleFactor: unit} = St.ThemeContext.get_for_stage(global.stage);
        const separators = first.length && rest.length ? 1 : 0;
        const next = metrics({
            room: this._room - 2 * GAP * unit, count: first.length + rest.length + 1, separators,
            size: this._settings.get_int('icon-size'), zoom: this._settings.get_double('magnification'), unit,
        });
        const redraw = !this._metrics || next.slot !== this._metrics.slot;
        this._metrics = next;
        const plain = this._settings.get_double('magnification') <= 1;

        for (const [id, item] of this._items) {
            if (id !== GRID && !apps.has(id))
                this._drop_(id, item);
        }
        const fresh = new Set();
        for (const [id, app] of [...apps, [GRID, null]]) {
            if (!this._items.has(id)) {
                this._items.set(id, this._add(id, app));
                fresh.add(id);
            }
            if (redraw || fresh.has(id))
                this._items.get(id).lay(next, this._side, plain);
        }
        if (this._starting) {
            this._items.get(this._starting.get_id())?.launch();
            this._starting = null;
        }

        const ids = [...first, ...separators ? [null] : [], ...rest, GRID];
        const {length, at} = centres(ids.map(id => id ? 'icon' : 'separator'), next.slot, unit);
        const old = new Map(this._parts.map(({actor}, i) => [actor, this._now(i)]));
        this._half = {from: this._half ? this._halfNow() : length / 2, to: length / 2};
        this._parts = ids.map((id, i) => {
            const actor = id ? this._items.get(id) : this._separator;
            return {actor, to: at[i], from: old.get(actor) ?? at[i]};
        });
        this._firstEnd = first.length;
        this._place(length, unit, !!separators);
        this._update(fresh);

        if (this._shown && !redraw) {
            this._move.remove_transition('value');
            this._move.value = 0;
            this._move.ease(1, {duration: TIME.normal, mode: CURVE.move});
        } else {
            this._move.remove_transition('value');
            this._move.value = 1;
        }
        this._draw();
        this._sync();
    }

    // the layout, once per change
    _place(length, unit, separated) {
        const {icon, slot} = this._metrics;
        const thickness = (icon + INNER + OUTER) * unit;
        this._depth = thickness + GAP * unit;
        const edge = this._vertical ? this._root.width : this._root.height;
        this._start = edge - this._depth;
        const middle = this._middle, span = this._vertical ? this._root.height : this._root.width;
        this._put(this._shape, middle - length / 2, 0, length, thickness);
        for (const {sign, window, piece} of this._ends) {
            const shadow = SHADOW * unit;
            this._put(window, sign < 0 ? 0 : middle, -shadow, sign < 0 ? middle : span - middle, this._depth + shadow);
            const [along, across] = [sign < 0 ? middle : middle - span - span, this._side === 'left' ? GAP * unit : shadow];
            piece.set(this._vertical
                ? {x: across, y: along - (sign < 0 ? 0 : 0), width: thickness, height: 2 * span}
                : {x: along, y: across, width: 2 * span, height: thickness});
        }
        this._put(this._hit, middle - length / 2, 0, length, this._depth);
        // everything in it rests in its middle and is moved from there
        const base = (length - slot) / 2;
        for (const item of this._items.values())
            item.set_position(this._vertical ? 0 : base, this._vertical ? base : 0);
        const line = icon * 0.7 * unit;
        this._separator.visible = separated;
        this._separator.set(this._vertical
            ? {x: (this._side === 'left' ? GAP + OUTER : INNER) * unit + (icon * unit - line) / 2, y: length / 2, width: line, height: 1}
            : {x: length / 2, y: INNER * unit + (icon * unit - line) / 2, width: 1, height: line});
        this._present.set_position(this._vertical ? this._start : middle, this._vertical ? middle : this._start);

        if (this._settings.get_string('visibility') === 'always') {
            if (!this._strut) {
                this._strut = new Clutter.Actor();
                Main.layoutManager.addChrome(this._strut, {affectsStruts: true, affectsInputRegion: false});
            }
            const width = this._depth + GAP * unit;
            this._strut.set(this._vertical
                ? {x: this._root.x + (this._side === 'left' ? 0 : edge - width), y: this._root.y, width, height: span}
                : {x: this._root.x, y: this._root.y + edge - width, width: span, height: width});
        } else {
            this._strut?.destroy();
            this._strut = null;
        }
    }

    // marks, badges and where minimised windows go
    _update(fresh = new Set()) {
        const {focus_app: focus} = tracker();
        for (const {actor: item, to} of this._parts) {
            if (!(item instanceof Item))
                continue;
            const {app} = item;
            if (app) {
                const windows = this._visible(app);
                item.update({
                    windows: windows.length, active: app === focus && windows.length > 0,
                    badge: this._badges.get(app.get_id()), all: app.get_n_windows(),
                });
                const {x, y, size} = item.box;
                const [left, top] = this._vertical
                    ? [(this._side === 'left' ? 0 : this._start) + x, this._middle + to - size / 2]
                    : [this._middle + to - size / 2, this._start + y];
                const rect = new Mtk.Rectangle({x: this._root.x + left, y: this._root.y + top, width: size, height: size});
                app.get_windows().forEach(window => window.set_icon_geometry(rect));
            }
            if (fresh.has(app?.get_id() ?? GRID) && this._shown) {
                item.opacity = 0;
                item.ease({opacity: 255, duration: TIME.normal, mode: CURVE.enter});
            }
        }
        if (this._previews.item)
            this._previews.show(this._previews.item, this._previewed(this._previews.item));
    }

    _add(id, app) {
        const item = new Item(app, app?.get_name() ?? 'Show all apps', this._context.theme);
        this._hit.add_child(item);
        const {button} = item;
        button.connect('notify::hover', () => this._onItem(item, button.hover));
        button.connect('key-focus-in', () => this._showTip(item));
        button.connect('clicked', (_, which) => {
            const state = Clutter.get_current_event()?.get_state() ?? 0;
            this._click(item, which === Clutter.BUTTON_MIDDLE || (state & Clutter.ModifierType.CONTROL_MASK) !== 0);
        });
        if (!app)
            return item;

        button.connect('button-press-event', (_, event) => {
            if (event.get_button() !== Clutter.BUTTON_SECONDARY)
                return Clutter.EVENT_PROPAGATE;
            this._openMenu(item);
            return Clutter.EVENT_STOP;
        });
        button.connect('popup-menu', () => {
            this._openMenu(item);
            item.menu.actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
        });
        button.animateLaunch = () => item.launch(); // called by GNOME's app menu
        button._delegate = {
            dockItem: item, id, app,
            getDragActor: () => app.create_icon_texture(this._metrics.icon),
            getDragActorSource: () => item.picture,
        };
        const draggable = DND.makeDraggable(button, {timeoutThreshold: 200});
        draggable.connect('drag-begin', () => this._onDragBegin(item, id));
        draggable.connect('drag-end', () => this._onDragEnd(item));
        return item;
    }

    _drop_(id, item) {
        this._items.delete(id);
        item.menu?.destroy();
        item.menu = null;
        if (this._previews.item === item)
            this._previews.close();
        if (this._over === item)
            this._onItem(item, false);
        item.button.reactive = false;
        item.button.can_focus = false;
        item.ease({opacity: 0, duration: TIME.quick, mode: CURVE.leave, onComplete: () => item.destroy()});
    }

    // --- the lens

    _now(i) {
        const {from, to} = this._parts[i];
        return from + (to - from) * this._move.value;
    }

    _halfNow() {
        const {from, to} = this._half;
        return from + (to - from) * this._move.value;
    }

    // along: from the start of the screen
    _point(along) {
        if (this._held)
            return;
        this._pointer = along - this._middle;
        this._draw();
    }

    _draw() {
        if (this._gone || !this._metrics)
            return;
        const {reach} = this._metrics;
        const gain = this._zoom.value * (this._settings_zoom - 1);
        this._parts.forEach(({actor}, i) => {
            const at = this._now(i);
            const {shift, scale} = lens(at - this._pointer, reach, gain);
            if (actor instanceof Item)
                actor.place(at + shift, scale, this._vertical);
            else
                actor[this._along] = at + shift;
        });
        const half = this._halfNow();
        const [start, end] = [-half, half].map(at => at + lens(at - this._pointer, reach, gain).shift);
        this._ends[0].piece[this._along] = start;
        this._ends[1].piece[this._along] = end;
        this._shape[this._along] = (start + end) / 2;
        this._shape[this._vertical ? 'scale_y' : 'scale_x'] = (end - start) / (2 * this._half.to);
        if (this._tip.visible && this._tipped && this._tipped.get_parent())
            this._tip[this._along] = this._tipped[this._along] - this._tip.base;
    }
}
