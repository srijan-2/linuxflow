// SPDX-License-Identifier: GPL-2.0-or-later
// Which windows are tiled where, and which belong together. The other parts only ask this one to change something.
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {adapt, fit, overlaps, parse, TARGETS, toRect} from './geometry.js';
import {Glide} from './glide.js';

const SETTLE = 400; // ms after the last change of size before the result is checked
const ANSWER = 2000; // ms an app gets to follow, before what it shows counts as its answer
const TINY = 120; // px no tile gets smaller than, whatever the app says

// Over a screen lock, which stops the whole extension: windows by their number, so none is kept alive by this.
let remembered = null;

const size = r => ({width: r.width, height: r.height});
const workspaceOf = w => w.is_on_all_workspaces() ? null : w.get_workspace(); // also null: a second screen without workspaces

export class Tiles {
    // onChange(): tiles, groups or their places are not what they were
    constructor(settings, session, onChange) {
        this._settings = settings;
        this._session = session;
        this._onChange = onChange;
        // window -> {edges, monitor, before: {x, y, width, height} from the work area's corner, mates: its last group}
        this._tiles = new Map();
        this._groups = new Map(); // window -> Set of windows, itself included
        this._moved = new Set(); // windows that have just changed workspace
        this._limits = new WeakMap(); // window -> [width, height] it did not get smaller than
        this._normal = new WeakMap(); // window -> where it was before it was maximised
        this.glide = new Glide();
    }

    enable() {
        this.glide.enable();
        global.window_manager.connectObject('size-change', (_, actor, change, frame) => {
            const bigger = change === Meta.SizeChange.MAXIMIZE || change === Meta.SizeChange.FULLSCREEN;
            if (bigger && frame.width)
                this._normal.set(actor.meta_window, {x: frame.x, y: frame.y, ...size(frame)});
        }, this);
        global.display.connectObject(
            'workareas-changed', () => this.refresh(false),
            'window-entered-monitor', (_, monitor, window) => this._entered(window, monitor), this);
        global.workspace_manager.connectObject('active-workspace-changed', () => this._seen(), this);
        this._settings.connectObject('changed::gap', () => this.refresh(), this);
    }

    disable() {
        this._settings.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        [...this._tiles.keys(), ...this._groups.keys()].forEach(window => window.disconnectObject(this));
        this._tiles.clear();
        this._groups.clear();
        if (this._timer)
            GLib.source_remove(this._timer);
        if (this._partingId)
            GLib.source_remove(this._partingId);
        this._timer = this._partingId = 0;
        this._moved.clear();
        this.glide.disable();
    }

    // --- asking

    canTile(window) {
        // a maximised window says it cannot be resized, though it could be before
        return !!window && window.window_type === Meta.WindowType.NORMAL && !window.skip_taskbar && !window.is_fullscreen() &&
            (window.get_maximized() ? window.can_maximize() : window.allows_resize() && window.allows_move());
    }

    // {edges, monitor, before, name, asked} or undefined; it stays while the window is maximised or minimised
    get(window) {
        return this._tiles.get(window);
    }

    isShown(window) {
        return this._tiles.has(window) && !window.get_maximized() && !window.is_fullscreen() && !window.minimized &&
            global.display.get_n_monitors() > 0;
    }

    // the group of a window, itself included, or null
    group(window) {
        return this._groups.get(window) ?? null;
    }

    // the tiles that lie side by side with this one, itself included
    beside(window) {
        const tile = this._tiles.get(window);
        return tile ? [...this.group(window) ?? [window]].filter(w =>
            w === window || this.isShown(w) && this._tiles.get(w).monitor === tile.monitor) : [];
    }

    edges(windows) {
        return windows.map(w => this._tiles.get(w).edges);
    }

    get tiled() {
        return [...this._tiles.keys()];
    }

    get gap() {
        return this._settings.get_int('gap') * St.ThemeContext.get_for_stage(global.stage).scaleFactor;
    }

    area(window, monitor = this._tiles.get(window)?.monitor ?? window.get_monitor()) {
        // Asked about a screen that is gone, Mutter ends the whole Shell; window.get_monitor() can still name that one.
        const {display} = global;
        return window.get_work_area_for_monitor(monitor < display.get_n_monitors() ? monitor : display.get_primary_monitor());
    }

    // smallest sizes as fractions, for moving edges
    limits(windows) {
        return windows.map(w => {
            const [width, height] = this._limits.get(w) ?? [0, 0];
            const area = this.area(w);
            const {edges} = this._tiles.get(w);
            const [bare, spaced] = [toRect(edges, area), toRect(edges, area, this.gap)]; // the gap needs its room too
            return [(Math.max(width, TINY) + bare.width - spaced.width) / area.width,
                (Math.max(height, TINY) + bare.height - spaced.height) / area.height];
        });
    }

    // where a window is when it is neither tiled nor maximised
    normal(window) {
        if (!window.get_maximized() && !window.is_fullscreen())
            return window.get_frame_rect();
        const area = this.area(window);
        return this._normal.get(window) ?? { // it opened that way
            x: Math.round(area.x + area.width / 6), y: Math.round(area.y + area.height / 6),
            width: Math.round(area.width * 2 / 3), height: Math.round(area.height * 2 / 3),
        };
    }

    // the same from the corner of the work area, so it still means something on another screen
    origin(window) {
        const rect = this.normal(window);
        const area = this.area(window, window.get_monitor());
        return this._tiles.get(window)?.before ?? {x: rect.x - area.x, y: rect.y - area.y, ...size(rect)};
    }

    // the edges a target has right now, next to the tiles that are already there
    edgesFor(window, name, monitor = window.get_monitor()) {
        return adapt(TARGETS[name], this.edges(this._neighbours(window, monitor)));
    }

    // --- tiling

    // before: origin() of an earlier moment. from: where it glides from, if not from where it is.
    // name: of the target it was put on, if it was one.
    tile(window, edges, {monitor = window.get_monitor(), before = this.origin(window), from = null, name = ''} = {}) {
        if (!this.canTile(window))
            return false;
        this._leave(window);
        this._tiles.set(window, {edges, monitor, before, name});
        this._watch(window);
        if (window.minimized)
            window.unminimize();
        if (window.get_maximized())
            window.unmaximize(Meta.MaximizeFlags.BOTH);
        if (window.get_monitor() !== monitor)
            window.move_to_monitor(monitor);
        this._joinNeighbours(window);
        this._place(window, true, from);
        if (this._limits.has(window))
            this._fit(this.beside(window)); // known from its last tile
        window.raise(); // and with it its group
        this._onChange();
        return true;
    }

    // Back to the size and place before. to: another place, in stage coordinates; null: do not move it at all.
    untile(window, to) {
        const tile = this._tiles.get(window);
        if (!tile)
            return;
        this._tiles.delete(window);
        this._limits.delete(window); // it may allow less the next time
        this._leave(window);
        this._unwatch(window);
        if (to !== null) {
            const rect = to ?? this.home(window, tile);
            this.glide.expect(window);
            window.move_resize_frame(true, rect.x, rect.y, rect.width, rect.height);
        }
        this._onChange();
    }

    // where untile() puts the window: on the screen, even if that is not the one it was on
    home(window, tile = this._tiles.get(window)) {
        const area = this.area(window, window.get_monitor());
        const fit = (at, length, room) => Math.max(0, Math.min(at, room - length));
        const [width, height] = [Math.min(tile.before.width, area.width), Math.min(tile.before.height, area.height)];
        return {
            x: area.x + fit(tile.before.x, width, area.width), y: area.y + fit(tile.before.y, height, area.height), width, height,
        };
    }

    // new edges for windows that stay tiled; all: also place those whose edges are the same
    setEdges(windows, edges, {all = false, glide = false} = {}) {
        windows.forEach((window, i) => {
            const tile = this._tiles.get(window);
            const moved = edges[i].some((v, side) => v !== tile.edges[side]);
            tile.edges = edges[i];
            if (moved || all)
                this._place(window, glide);
        });
        this._onChange();
    }

    // Mutter ignores a new size while the app has still to answer the last step of a drag, if it is what the window has
    // right now. So look again.
    askAgain(window) {
        this._tiles.get(window).again = true;
    }

    forgetLimits(windows) {
        windows.forEach(w => this._limits.delete(w));
    }

    // a window that was asked to be smaller than this did not
    learnLimit(window, axis, pixels) {
        const limit = this._limits.get(window) ?? [0, 0];
        limit[axis] = pixels;
        this._limits.set(window, limit);
    }

    // puts everything where it belongs, when the work area or the gap is another one
    refresh(glide = true) {
        this.tiled.filter(w => this.isShown(w)).forEach(w => this._place(w, glide));
        this._onChange();
    }

    release() {
        this.tiled.forEach(w => this.untile(w, null));
    }

    _rect(window) {
        const {edges, monitor} = this._tiles.get(window);
        return toRect(edges, this.area(window, monitor), this.gap);
    }

    _place(window, glide, from) {
        const tile = this._tiles.get(window);
        const {x, y, width, height} = tile.asked = this._rect(window);
        tile.time = GLib.get_monotonic_time();
        tile.answered = false;
        if (glide)
            this.glide.expect(window, from);
        else
            this.glide.end(window);
        // not as the user's own move: if the window cannot get that small, Mutter would leave it where it is
        window.move_resize_frame(false, x, y, width, height);
        this._settleSoon();
    }

    // --- what the windows make of it

    _settleSoon() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE, () => {
            this._timer = 0;
            this._settle();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Mutter does not say how small a window can get, so look at what it did: one that is larger than its tile gets
    // more room, as far as its neighbours can give it. One that is somewhere else has been moved: not a tile any more.
    _settle() {
        if (this._session.running || global.display.is_grabbed()) { // a window in hand is not judged
            this._settleSoon();
            return;
        }
        const time = GLib.get_monotonic_time();
        const active = global.workspace_manager.get_active_workspace();
        let tight = [];
        // an app out of sight does not answer, so it is not judged before _seen()
        for (const window of this.tiled.filter(w => this.isShown(w) && w.located_on_workspace(active))) {
            const tile = this._tiles.get(window);
            // shortcut: an app busy for longer than this is judged by its old size; ask again if that is ever seen
            if (!tile.answered && time - tile.time < ANSWER * 1000) {
                this._settleSoon();
                continue;
            }
            const [want, frame] = [this._rect(window), window.get_frame_rect()];
            if (['x', 'y', 'width', 'height'].some(k => want[k] !== tile.asked[k])) {
                this._place(window, true); // the work area changed while it was maximised or the screen locked
                continue;
            }
            const axes = [['x', 'width'], ['y', 'height']];
            const large = axes.map(([, length]) => frame[length] > tile.asked[length] + 1);
            // one that is too large may have been pushed back onto the screen
            if (axes.some(([at], axis) => !large[axis] && Math.abs(frame[at] - tile.asked[at]) > 2)) {
                this.untile(window, null);
                continue;
            }
            if (tile.again && axes.some(([, length]) => frame[length] !== tile.asked[length])) {
                tile.again = false;
                this._place(window, false);
                continue;
            }
            axes.forEach(([, length], axis) => large[axis] && this.learnLimit(window, axis, frame[length]));
            if (large.includes(true))
                tight.push(window);
        }
        while (tight.length) {
            const windows = this.beside(tight[0]);
            tight = tight.filter(w => !windows.includes(w));
            this._fit(windows);
        }
    }

    // another workspace is in view: its apps have from now on to follow
    _seen() {
        const time = GLib.get_monotonic_time();
        this._tiles.forEach(tile => (tile.time = time));
        if (this._tiles.size)
            this._settleSoon();
    }

    // without room for everybody this changes nothing, and Mutter keeps what is too large on the screen
    _fit(windows) {
        this.setEdges(windows, fit(this.edges(windows), this.limits(windows)), {glide: true});
    }

    _watch(window) {
        window.disconnectObject(this);
        window.connectObject(
            'raised', () => this._raised(window),
            'notify::minimized', () => this._minimised(window),
            'workspace-changed', () => this._parted(window),
            'size-changed', () => this._answered(window),
            'position-changed', () => this._answered(window),
            'unmanaged', () => {
                this._tiles.delete(window);
                this._moved.delete(window);
                this._leave(window);
                window.disconnectObject(this);
                this._onChange();
            }, this);
    }

    // Out of its group, unless the whole group went. A moment later, as they go one by one: the module Monitors moves all
    // windows of a screen whenever another one switches its workspace.
    _parted(window) {
        this._moved.add(window);
        this._partingId ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._partingId = 0;
            for (const w of this._moved) {
                if ([...this.group(w) ?? []].some(other => workspaceOf(other) !== workspaceOf(w)))
                    this._part(w);
            }
            this._moved.clear();
            this._reunite();
            this._onChange();
            return GLib.SOURCE_REMOVE;
        });
    }

    _answered(window) {
        const tile = this._tiles.get(window);
        if (!tile)
            return;
        tile.answered = true;
        this._settleSoon();
        this._onChange();
    }

    _unwatch(window) {
        if (!this._tiles.has(window) && !this._groups.has(window))
            window.disconnectObject(this);
    }

    // taken to another screen by GNOME's shortcut, or because its own is gone: the same tile there
    _entered(window, monitor) {
        const tile = this._tiles.get(window);
        if (!tile || tile.monitor === monitor || this._session.running)
            return;
        this._part(window);
        tile.monitor = monitor;
        if (!this.isShown(window))
            return;
        this._joinNeighbours(window);
        this._reunite();
        this._place(window, true);
        this._onChange();
    }

    // --- groups

    // Tiles that lie side by side belong together; whatever would be covered leaves the group.
    _joinNeighbours(window) {
        const {edges, monitor} = this._tiles.get(window);
        const [covered, visible] = [[], []];
        this._neighbours(window, monitor).forEach(w =>
            (overlaps(this._tiles.get(w).edges, edges) ? covered : visible).push(w));
        if (!visible.length)
            return;
        covered.forEach(w => this._part(w));
        this.join(window, visible[0]);
    }

    // the topmost tiles on a screen, without the window itself
    _neighbours(window, monitor) {
        const candidates = this.tiled.filter(w => w !== window && this.isShown(w) &&
            this._tiles.get(w).monitor === monitor && workspaceOf(w) === workspaceOf(window));
        const top = global.display.sort_windows_by_stacking(candidates).at(-1);
        return top ? this.beside(top).filter(w => w !== window) : [];
    }

    // window joins the group of other, or starts one with it
    join(window, other) {
        this._leave(window);
        const group = this._groups.get(other) ?? new Set([other]);
        group.add(window);
        for (const w of [window, other]) {
            this._groups.set(w, group);
            this._watch(w);
        }
    }

    leaveGroup(window) {
        this.group(window)?.forEach(w => delete this._tiles.get(w)?.mates); // the user wants it so
        this._leave(window);
        this._onChange();
    }

    // Out of its group because it or another went elsewhere, or is covered. Tiles that lie side by side again some time
    // later find each other: back from a workspace for a fullscreen video, or when the second screen is plugged in again.
    _part(window) {
        const group = [...this.group(window) ?? []];
        for (const tile of group.map(w => this._tiles.get(w)).filter(Boolean))
            tile.mates ??= group;
        this._leave(window);
    }

    _reunite() {
        for (const [window, tile] of this._tiles) {
            if (!tile.mates || this._groups.has(window) || !this.isShown(window))
                continue;
            const mate = tile.mates.find(w => w !== window && this.isShown(w) && this._tiles.get(w).monitor === tile.monitor &&
                workspaceOf(w) === workspaceOf(window) && !this.beside(w).some(b => overlaps(this._tiles.get(b).edges, tile.edges)));
            if (!mate)
                continue;
            this.join(window, mate);
            if (tile.mates.every(w => !this._tiles.has(w) || this.group(window).has(w)))
                this.group(window).forEach(w => delete this._tiles.get(w)?.mates);
        }
    }

    _leave(window) {
        const group = this._groups.get(window);
        if (!group)
            return;
        group.delete(window);
        this._groups.delete(window);
        this._unwatch(window);
        if (group.size === 1) { // one is no group
            const [last] = group;
            this._groups.delete(last);
            this._unwatch(last);
        }
    }

    // the other windows of its group, bottom to top, if groups act together right now
    _companions(window) {
        const group = this._groups.get(window);
        if (!group || this._busy || this._session.running || !this._settings.get_boolean('groups'))
            return [];
        return global.display.sort_windows_by_stacking([...group].filter(w => w !== window));
    }

    // what this does to other windows is not to be answered again
    _quietly(run) {
        this._busy = true;
        try {
            run();
        } finally {
            this._busy = false;
        }
    }

    _raised(window) {
        const others = this._companions(window).filter(w => !w.minimized);
        if (others.length)
            this._quietly(() => [...others, window].forEach(w => w.raise())); // raising does not move the focus
        this._onChange();
    }

    _minimised(window) {
        const {minimized} = window;
        const others = this._companions(window).filter(w => w.minimized !== minimized);
        if (others.length) {
            this._quietly(() => {
                others.forEach(w => minimized ? w.minimize() : w.unminimize());
                if (!minimized)
                    window.raise();
            });
        }
        if (!minimized && this._tiles.has(window))
            this._settleSoon(); // the work area may be another one now
        this._onChange();
    }

    // --- keeping

    remember() {
        const id = w => w.get_stable_sequence();
        remembered = {
            tiles: this.tiled.map(w => ({id: id(w), ...this._tiles.get(w), mates: this._tiles.get(w).mates?.map(id)})),
            groups: [...new Set(this._groups.values())].map(group => [...group].map(id)),
        };
    }

    // tiling: whether tiles are ours to keep; groups are in any case
    recall(tiling) {
        const all = new Map(global.display.list_all_windows().map(w => [w.get_stable_sequence(), w]));
        const screens = global.display.get_n_monitors();
        for (const {id, mates, ...tile} of tiling ? remembered?.tiles ?? [] : []) {
            const window = all.get(id);
            if (window) {
                this._tiles.set(window, {
                    ...tile, answered: true, mates: mates?.map(m => all.get(m)).filter(Boolean),
                    monitor: tile.monitor < screens ? tile.monitor : window.get_monitor(),
                });
                this._watch(window);
            }
        }
        for (const [first, ...rest] of remembered?.groups.map(g => g.map(id => all.get(id)).filter(Boolean)) ?? [])
            rest.forEach(w => this.join(w, first));
        remembered = null;
        if (this._tiles.size)
            this._settleSoon(); // the screens may be other ones now
        this._onChange();
    }

    forget() {
        remembered = null;
    }

    // for a profile: windows by their place in the list, everything as fractions
    save(windows) {
        const tiles = windows.flatMap((window, i) => {
            const tile = this._tiles.get(window);
            if (!tile)
                return [];
            const area = this.area(window);
            const clamp = v => Math.min(Math.max(v, 0), 1);
            const {x, y, width, height} = tile.before;
            return [{window: i, edges: tile.edges, before: {
                x: clamp(x / area.width), y: clamp(y / area.height), w: clamp(width / area.width), h: clamp(height / area.height),
            }}];
        });
        const groups = [...new Set(this._groups.values())]
            .map(group => [...group].map(w => windows.indexOf(w)).filter(i => i >= 0)).filter(g => g.length > 1);
        return {tiles, groups};
    }

    restore(data, windows, tiling) {
        const {tiles, groups} = parse(data, windows.length);
        for (const window of windows.filter(Boolean)) {
            this._tiles.delete(window);
            this._leave(window);
            this._unwatch(window);
        }
        for (const {window: i, edges, before: {x, y, w, h}} of tiling ? tiles : []) {
            const window = windows[i];
            if (!window || !this.canTile(window))
                continue;
            const monitor = window.get_monitor();
            const area = this.area(window, monitor);
            this._tiles.set(window, {edges, monitor, before: {
                x: Math.round(x * area.width), y: Math.round(y * area.height),
                width: Math.round(w * area.width), height: Math.round(h * area.height),
            }});
            this._watch(window);
            if (this.isShown(window))
                this._place(window, true);
            else // when it is seen again
                Object.assign(this._tiles.get(window), {asked: this._rect(window), answered: true});
        }
        for (const [first, ...rest] of groups.map(g => g.map(i => windows[i]).filter(Boolean)))
            rest.forEach(w => this.join(w, first));
        this._onChange();
    }
}
