// SPDX-License-Identifier: GPL-2.0-or-later
// Tiles side by side share their edges: moving one moves the other. By the window's own edge, or by the gap between
// them, where a lume shows that it can be taken.
import Clutter from 'gi://Clutter';
import Graphene from 'gi://Graphene';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {CURVE, TIME} from '../../ui/motion.js';
import {dividers, edgeAt, moveEdge, sideOf, toRect} from './geometry.js';

const {RESIZING_NW, RESIZING_SE, KEYBOARD_RESIZING_UNKNOWN, KEYBOARD_MOVING} = Meta.GrabOp;
const RESIZING = (RESIZING_NW | RESIZING_SE | KEYBOARD_RESIZING_UNKNOWN) & ~KEYBOARD_MOVING; // bits moving does not have
const THIN = 4; // px; a smaller gap is too small to take
const LUME = {length: 40, width: 3};

export class SharedEdges {
    constructor(tiles) {
        this._tiles = tiles;
        this._handles = new Map(); // window and side -> Handle
    }

    enable() {
        global.display.connectObject(
            'grab-op-begin', (_, window, op) => this._begin(window, op),
            'grab-op-end', () => this._end(),
            'restacked', () => this.update(), this);
        global.workspace_manager.connectObject('active-workspace-changed', () => this.update(), this);
    }

    disable() {
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        this._stop();
        this._handles.forEach(h => h.actor.destroy());
        this._handles.clear();
    }

    // --- following a window that is being resized

    _begin(window, op) {
        this._stop();
        if (!(op & RESIZING) || !window || !this._tiles.isShown(window))
            return;
        this._window = window;
        this._windows = this._tiles.beside(window);
        this._start = this._tiles.edges(this._windows); // every step starts from here, so nothing adds up
        this._edges = this._start;
        this._origin = this._tiles.get(window).asked;
        this._tiles.forgetLimits(this._windows); // an app may allow less today than yesterday
        this._windows.forEach(w => this._tiles.glide.end(w));
        window.connectObject('size-changed', () => this._step(), 'unmanaged', () => this._stop(), this);
    }

    _stop() {
        this._window?.disconnectObject(this);
        this._window = this._windows = null;
    }

    _step() {
        const window = this._window;
        const i = this._windows.indexOf(window);
        const area = this._tiles.area(window);
        const {gap} = this._tiles;
        const frame = window.get_frame_rect();
        this._learn(area);
        const limits = this._tiles.limits(this._windows);
        let edges = this._start;
        for (const side of [0, 1, 2, 3]) {
            const pixel = sideOf(frame, side);
            if (pixel !== sideOf(this._origin, side))
                edges = moveEdge(edges, i, side, edgeAt(pixel, side, area, gap), limits);
        }
        this._edges = edges;
        // the window in hand is Mutter's until it is let go
        const others = this._windows.map((w, j) => j).filter(j => j !== i);
        this._tiles.setEdges(others.map(j => this._windows[j]), others.map(j => edges[j]));
    }

    // A neighbour that has been put in its new place, or was pushed back from there onto the screen, but is larger than
    // it was told to be cannot get any smaller. One that has not moved may just be slow; it is under the window in hand
    // until the end, and so is one without a gap, where being pushed back looks the same as not having moved yet.
    _learn(area) {
        for (const w of this._windows.filter(n => n !== this._window)) {
            const {asked} = this._tiles.get(w);
            const frame = w.get_frame_rect();
            [['x', 'width'], ['y', 'height']].forEach(([at, length], axis) => {
                const pushed = this._tiles.gap && frame[at] + frame[length] === area[at] + area[length];
                if (asked[at] > area[at] && frame[length] > asked[length] + 1 && (frame[at] === asked[at] || pushed))
                    this._tiles.learnLimit(w, axis, frame[length]);
            });
        }
    }

    _end() {
        const {_window: window, _windows: windows, _edges: edges} = this;
        if (!windows)
            return;
        this._stop();
        this._tiles.setEdges(windows, edges, {all: true, glide: true});
        this._tiles.askAgain(window);
        this._handles.forEach(h => h.release());
    }

    // --- the gap itself

    // They lie among the windows, right above the tiles, so whatever covers the tiles covers them too.
    update() {
        const {gap} = this._tiles;
        const active = global.workspace_manager.get_active_workspace();
        const seen = new Set();
        const old = this._handles;
        this._handles = new Map();
        for (const window of gap >= THIN ? this._tiles.tiled : []) {
            if (seen.has(window) || !this._tiles.isShown(window) || !window.located_on_workspace(active))
                continue;
            const windows = this._tiles.beside(window);
            windows.forEach(w => seen.add(w));
            const top = global.display.sort_windows_by_stacking(windows).at(-1).get_compositor_private();
            for (const line of dividers(this._tiles.edges(windows))) {
                const key = `${windows[line.tile].get_id()} ${line.side}`;
                const handle = old.get(key) ?? new Handle(windows[line.tile], line.side);
                old.delete(key);
                this._handles.set(key, handle);
                handle.place(line, this._tiles.area(window), gap);
                if (top?.get_parent() === global.window_group)
                    global.window_group.set_child_above_sibling(handle.actor, top);
            }
        }
        old.forEach(h => h.actor.destroy());
    }
}

// The gap at the right of or below a window
class Handle {
    constructor(window, side) {
        this._upright = side === 2;
        this.actor = new St.Widget({reactive: true, layout_manager: new Clutter.BinLayout()});
        const [thick, long] = this._upright ? ['width', 'height'] : ['height', 'width'];
        this._lume = new St.Widget({
            style_class: 'sp-lume', opacity: 0, pivot_point: new Graphene.Point({x: 0.5, y: 0.5}),
            [thick]: LUME.width, [long]: LUME.length, [`scale_${this._upright ? 'y' : 'x'}`]: 0.4,
            x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
        });
        this.actor.add_child(this._lume);
        global.window_group.add_child(this.actor);
        this.actor.connect('enter-event', () => this._hover(true));
        this.actor.connect('leave-event', () => this._held || this._hover(false)); // a drag takes the pointer away
        this.actor.connect('destroy', () => {
            this._lume = null;
            if (this._on)
                global.display.set_cursor(Meta.Cursor.DEFAULT);
        });
        this.actor.connect('button-press-event', (_, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._held = true; // the pointer leaves before the next line is done
            this._held = window.begin_grab_op(this._upright ? Meta.GrabOp.RESIZING_E : Meta.GrabOp.RESIZING_S, event.get_device(),
                event.get_event_sequence(), event.get_time(), new Graphene.Point({x, y}));
            return Clutter.EVENT_STOP;
        });
    }

    place({side, at, from, to}, area, gap) {
        // the gap is what is left out on both sides of the line
        const [before, after] = this._upright ? [[0, from, at, to], [at, from, 1, to]] : [[from, 0, to, at], [from, at, to, 1]];
        const [a, b] = [toRect(before, area, gap), toRect(after, area, gap)];
        const start = sideOf(a, side);
        this.actor.set(this._upright ? {x: start, y: a.y, width: b.x - start, height: a.height}
            : {x: a.x, y: start, width: a.width, height: b.y - start});
    }

    release() {
        this._held = false;
        this._hover(this.actor.has_pointer);
    }

    _hover(on) {
        if (!this._lume || on === !!this._on)
            return;
        this._on = on;
        global.display.set_cursor(!on ? Meta.Cursor.DEFAULT
            : this._upright ? Meta.Cursor.EAST_RESIZE : Meta.Cursor.SOUTH_RESIZE);
        this._lume.ease({
            opacity: on ? 255 : 0, [`scale_${this._upright ? 'y' : 'x'}`]: on ? 1 : 0.4,
            duration: TIME.quick, mode: on ? CURVE.enter : CURVE.leave,
        });
    }
}
