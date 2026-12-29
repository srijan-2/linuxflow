// SPDX-License-Identifier: GPL-2.0-or-later
// Holding a dragged window at the left or right end of the screen takes it to the next workspace.
// GNOME's own tiling and Tiling Assistant act on release, this acts while holding: whoever lets go
// before the hint is full gets the tile, whoever waits gets the workspace, and can still tile there.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';

const HOLD = 600; // ms at the edge before the first switch
const REPEAT = 1100; // and before each one after that: long enough to see where one is
const TRACK = {width: 12, height: 220};

export class EdgeDrag {
    // monitors(): the module that gives every monitor a workspace of its own, or null
    constructor(workspaces, monitors) {
        this._workspaces = workspaces;
        this._monitors = monitors;
    }

    enable() {
        this._cursor = Meta.CursorTracker.get_for_display(global.display);
        global.display.connectObject(
            'grab-op-begin', (_, window, op) => this._begin(window, op),
            'grab-op-end', () => this._end(), this);
    }

    disable() {
        global.display.disconnectObject(this);
        this._end();
    }

    _begin(window, op) {
        this._end();
        const moving = op === Meta.GrabOp.MOVING || op === Meta.GrabOp.MOVING_UNCONSTRAINED; // by pointer, not keyboard
        if (!moving || !window || window.is_on_all_workspaces())
            return;
        this._window = window;
        this._cursor.connectObject('position-invalidated', () => this._moved(HOLD), this);
    }

    _end() {
        this._cursor?.disconnectObject(this);
        this._window = null;
        this._cancel();
    }

    // -> {direction, index, monitor, y} at an end of the desktop, else null
    _edge() {
        const [x, y] = global.get_pointer();
        const index = global.display.get_current_monitor();
        const monitor = Main.layoutManager.monitors[index];
        const direction = !monitor ? null : x <= monitor.x ? 'LEFT' : x >= monitor.x + monitor.width - 1 ? 'RIGHT' : null;
        if (!direction || global.display.get_monitor_neighbor_index(index, Meta.DisplayDirection[direction]) >= 0)
            return null;
        return {direction, index, monitor, y};
    }

    _moved(hold) {
        const edge = this._edge();
        const active = edge && this._shownOn(edge.index);
        const target = edge && active.get_neighbor(Meta.MotionDirection[edge.direction]);
        if (!target || target === active) {
            this._cancel();
            return;
        }
        if (this._timer)
            return; // already counting; moving along the edge is fine
        this._showHint(edge, target, hold);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, hold, () => {
            this._timer = 0;
            this._cancel();
            this._go(edge);
            return GLib.SOURCE_REMOVE;
        });
    }

    _shownOn(index) {
        return this._monitors()?.shownOn(index) ?? global.workspace_manager.get_active_workspace();
    }

    _go({direction, index}) {
        const active = this._shownOn(index);
        const target = active.get_neighbor(Meta.MotionDirection[direction]);
        if (target === active)
            return;
        const monitors = this._monitors();
        if (monitors && !monitors.isMain(index)) {
            monitors.switchTo(index, target, this._window);
            this._moved(REPEAT);
            return;
        }
        // Mutter takes the window being dragged along to the new workspace, and the drag goes on.
        // This keeps it under the pointer in GNOME's animation instead of sliding with the old workspace.
        if (Main.wm._workspaceAnimation)
            Main.wm._workspaceAnimation.movingWindow = this._window;
        target.activate(global.get_current_time());
        this._moved(REPEAT);
    }

    _cancel() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        const hint = this._hint;
        this._hint = null;
        hint?.remove_all_transitions();
        hint?.ease({opacity: 0, duration: TIME.quick, mode: CURVE.leave, onComplete: () => hint.destroy()});
    }

    // a lume that grows along the edge until the switch, and where it leads
    _showHint({direction, monitor, y}, target, hold) {
        const {scaleFactor: k} = St.ThemeContext.get_for_stage(global.stage);
        const left = direction === 'LEFT';
        const hint = this._hint = new St.Widget({opacity: 0, width: monitor.width, height: TRACK.height * k});
        hint.set_position(monitor.x,
            Math.round(Math.min(Math.max(y - hint.height / 2, monitor.y), monitor.y + monitor.height - hint.height)));
        // on a surface of its own, because GNOME's tile preview behind it has the accent colour too
        const track = new St.Widget({style_class: 'sp-surface-low', width: TRACK.width * k, height: hint.height});
        const lume = new St.Widget({
            style_class: 'sp-lume', x: 4 * k, y: 4 * k, width: track.width - 8 * k, height: hint.height - 8 * k,
            pivot_point: new Graphene.Point({x: 0.5, y: 0.5}), scale_y: 0.05,
        });
        const name = new St.Label({
            style_class: 'sp-surface-low sp-flow-edge-name', text: this._workspaces.nameOf(target) ?? '',
        });
        track.add_child(lume);
        hint.add_child(track);
        hint.add_child(name);
        Main.uiGroup.add_child(hint);
        const [, , width, height] = name.get_preferred_size();
        const gap = 4 * k;
        track.x = left ? gap : monitor.width - track.width - gap;
        name.set_position(left ? track.x + track.width + 2 * gap : track.x - width - 2 * gap, Math.round((hint.height - height) / 2));

        hint.ease({opacity: 255, duration: TIME.quick, mode: CURVE.enter});
        lume.ease({scale_y: 1, duration: hold, mode: Clutter.AnimationMode.LINEAR});
    }
}
