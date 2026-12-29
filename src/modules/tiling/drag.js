// SPDX-License-Identifier: GPL-2.0-or-later
// Dragging windows into tiles and out of them. GNOME shows a target only for halves and the whole screen; this
// replaces it with one surface for all targets, which glides from one to the next.
// Flow's edge drag lives beside this: it acts while holding at the edge, this on release.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';
import {targetAt, toRect} from './geometry.js';

const LOOSE = 16; // px a tile has to be dragged before it comes loose
const PASSING = 250; // ms at the edge to another screen before it counts: most only pass it
const DIRECTIONS = {left: 'LEFT', right: 'RIGHT', top: 'UP', bottom: 'DOWN', maximize: 'UP'};

export class DragTargets {
    // onTiled(window): one was dropped on a tile
    constructor(tiles, onTiled) {
        this._tiles = tiles;
        this._onTiled = onTiled;
    }

    enable() {
        this._cursor = Meta.CursorTracker.get_for_display(global.display);
        global.display.connectObject(
            'grab-op-begin', (_, window, op) => this._begin(window, op),
            'grab-op-end', () => this._end(), this);
    }

    disable() {
        global.display.disconnectObject(this);
        this._stop();
        this._preview?.destroy();
        this._preview = null;
    }

    _begin(window, op) {
        this._stop();
        const moving = op === Meta.GrabOp.MOVING || op === Meta.GrabOp.MOVING_UNCONSTRAINED; // by pointer, not keyboard
        if (!moving || !this._tiles.canTile(window))
            return;
        this._window = window;
        this._before = this._tiles.origin(window);
        this._tile = this._tiles.isShown(window) ? this._tiles.get(window) : null;
        this._start = global.get_pointer();
        this._frame = window.get_frame_rect();
        this._cursor.connectObject('position-invalidated', () => this._moved(), this);
        window.connectObject('unmanaged', () => this._stop(), this);
    }

    _stop() {
        this._cursor?.disconnectObject(this);
        this._window?.disconnectObject(this);
        this._window = this._tile = this._pull = null;
        this._cancelTimer();
        this._show(null);
    }

    _cancelTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._next = null;
    }

    _moved() {
        const [x, y] = global.get_pointer();
        if (this._tile && !this._pull && Math.hypot(x - this._start[0], y - this._start[1]) > LOOSE)
            this._loosen();

        const index = global.display.get_current_monitor();
        const monitor = Main.layoutManager.monitors[index];
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const name = monitor && targetAt(x, y, monitor, this._tiles.area(this._window, index), scaleFactor);
        const target = name ? {name, index} : null;
        const same = (a, b) => a?.name === b?.name && a?.index === b?.index;
        if (this._next && same(target, this._next))
            return; // counting
        this._cancelTimer();
        if (same(target, this._target))
            return;
        const passing = name?.split('-').some(side => global.display.get_monitor_neighbor_index(index,
            Meta.DisplayDirection[DIRECTIONS[side]]) >= 0);
        if (!passing) {
            this._show(target);
            return;
        }
        this._show(null);
        this._next = target;
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PASSING, () => {
            this._timer = 0;
            this._next = null;
            this._show(target);
            return GLib.SOURCE_REMOVE;
        });
    }

    // The tile gets its old size back while it is being dragged. Mutter keeps the corner of the window where it was
    // under the pointer, which could now be beside the window, so its place is corrected after every step.
    _loosen() {
        const window = this._window;
        const {width, height} = this._tiles.home(window);
        const inside = (this._start[0] - this._frame.x) / this._frame.width;
        this._pull = Math.round(inside * (this._frame.width - width));
        const {x, y} = window.get_frame_rect();
        window.connectObject('position-changed', () => {
            if (this._pulling)
                return;
            const frame = window.get_frame_rect();
            this._pulling = true;
            window.move_frame(true, frame.x + this._pull, frame.y);
            this._pulling = false;
        }, this);
        this._pulling = true;
        this._tiles.untile(window, {x: x + this._pull, y, width, height});
        this._pulling = false;
    }

    _end() {
        const {_window: window, _target: target, _tile: tile, _pull: pull, _before: before} = this;
        if (!window)
            return;
        // Mutter ends a drag that Esc cancelled with the button still down
        const cancelled = global.get_pointer()[2] & Clutter.ModifierType.BUTTON1_MASK;
        this._stop();
        if (cancelled || tile && pull === null) {
            if (tile)
                this._tiles.tile(window, tile.edges, {monitor: tile.monitor, name: tile.name, before});
        } else if (target?.name === 'maximize') {
            if (window.get_monitor() !== target.index)
                window.move_to_monitor(target.index);
            if (window.can_maximize())
                window.maximize(Meta.MaximizeFlags.BOTH);
        } else if (target) {
            const {name, index} = target;
            if (this._tiles.tile(window, this._tiles.edgesFor(window, name, index), {monitor: index, before, name}))
                this._onTiled(window);
        }
    }

    // target: {name, index} or null
    _show(target) {
        this._target = target;
        if (!target) {
            this._preview?.ease({
                opacity: 0, duration: TIME.quick, mode: CURVE.leave, onComplete: () => this._preview.hide(),
            });
            return;
        }
        if (!this._preview) {
            this._preview = new St.Widget({opacity: 0, visible: false, layout_manager: new Clutter.BinLayout()});
            // thinner than other surfaces: what will be covered stays in sight
            this._preview.add_child(new St.Widget({style_class: 'sp-surface', opacity: 170, x_expand: true, y_expand: true}));
            this._preview.add_child(new St.Widget({
                style_class: 'sp-lume sp-tiling-mark', x_expand: true, y_expand: true,
                x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.END,
            }));
        }
        const actor = this._window.get_compositor_private();
        const {name, index} = target;
        const area = this._tiles.area(this._window, index);
        const rect = name === 'maximize' ? area : toRect(this._tiles.edgesFor(this._window, name, index), area, this._tiles.gap);
        const {x, y, width, height} = rect;
        this._preview.get_parent()?.remove_child(this._preview);
        global.window_group.insert_child_below(this._preview, actor);
        if (!this._preview.visible || this._monitor !== index) {
            // it comes out from under the window
            const frame = this._window.get_frame_rect();
            this._preview.remove_all_transitions();
            this._preview.set({x: frame.x, y: frame.y, width: frame.width, height: frame.height, opacity: 0});
            this._preview.show();
        }
        this._monitor = index;
        this._preview.ease({x, y, width, height, opacity: 255, duration: TIME.normal, mode: CURVE.enter});
    }
}
