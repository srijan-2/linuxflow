// SPDX-License-Identifier: GPL-2.0-or-later
// Monitors (experimental): every monitor shows a workspace of its own. Mutter 46 cannot do that; it has one active
// workspace for all of them. So windows are moved between GNOME's workspaces behind the scenes, by the rule in
// monitors/plan.js. All changes end up in settle(), which runs before the next frame is drawn: whatever GNOME,
// an app or a cable did, nobody sees the state in between.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {fromFraction, toFraction} from '../layout.js';
import {allWorkspaces, Screens} from '../placing.js';
import {nameMonitors, plan, trade} from './monitors/plan.js';
import {giveBack, takeOver} from './monitors/setting.js';
import {jump, View} from './monitors/view.js';

const KEYS = ['left', 'right', 'up', 'down', 'last', ...Array.from({length: 12}, (_, i) => i + 1)]
    .flatMap(target => [`switch-to-workspace-${target}`, `move-to-workspace-${target}`]);
const MODES = Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW;
const SCROLL_PAUSE = 150; // ms between two workspaces, like GNOME
const ASK = 50, TRIES = 40; // ms, times: until Mutter has told the names of new monitors
const PROCESS = new Gio.Credentials().get_unix_pid(); // window ids mean nothing in another one

const wm = global.workspace_manager;
const isPlain = window => !window.is_on_all_workspaces() && !window.is_override_redirect() && window.get_workspace() &&
    ![Meta.WindowType.DESKTOP, Meta.WindowType.DOCK].includes(window.window_type);
// Mutter keeps a dialog on the workspace of its parent, so only the parent needs moving
const rootOf = window => window?.get_transient_for() ? rootOf(window.get_transient_for()) : window;
const recent = (a, b) => a.get_user_time() - b.get_user_time();

export class Monitors {
    static giveBack(context) {
        giveBack(context.settings('monitors'));
    }

    constructor(context) {
        this._context = context;
        this._state = null; // see plan.js; the entries of windows also have .place, a fraction of the work area
        this._names = null; // by monitor index, null until they are known
    }

    enable() {
        View.check(); // here, where a failure is reported, and before any setting of GNOME's is changed
        this._settings = this._context.settings('monitors');
        this._mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
        this._screens = new Screens();
        this._state = this._load();
        Main.layoutManager.connectObject('monitors-changed', () => this._plugged(), this);
        this._plugged();
    }

    // On a lock everything stays as it is. When switched off, windows go to the workspaces they belong to.
    disable() {
        Main.layoutManager.disconnectObject(this);
        const off = this._context.extension.switchedOff('monitors');
        if (this._running) {
            this.settle();
            for (const [window, {home}] of off ? this._sorted(this._state) : [])
                window.change_workspace(home);
        }
        this._stop();
        this._screens?.destroy();
        if (this._asking)
            GLib.source_remove(this._asking);
        this._asking = 0;
        if (!this._settings)
            return;
        if (!off) {
            this._save();
            return;
        }
        giveBack(this._settings);
        this._settings.reset('state');
        this._state = null;
    }

    // --- for other modules. Monitors by index; workspaces are the ones the user sees, not where Mutter has them

    get on() {
        return !!this._running && !!this._names && !!this._state && !Meta.prefs_get_workspaces_only_on_primary();
    }

    isMain(index) {
        return !this.on || index === Main.layoutManager.primaryIndex;
    }

    shownOn(index) {
        return this.isMain(index) ? wm.get_active_workspace() : this._state.shown.get(this._names[index]);
    }

    // where a window on that monitor has to be to belong to the workspace
    realOn(index, workspace) {
        return trade(workspace, this.shownOn(index), wm.get_active_workspace());
    }

    // the workspace the window belongs to
    homeOf(window) {
        const root = rootOf(window);
        return root.get_workspace() && this.realOn(root.get_monitor(), root.get_workspace());
    }

    // window: one to take along, for instance the one being dragged
    switchTo(index, workspace, window = null, animate = true) {
        this.settle();
        if (this.isMain(index)) {
            if (window)
                Main.wm.actionMoveWindow(window, workspace);
            else
                Main.wm.actionMoveWorkspace(workspace);
            return;
        }
        const from = this.shownOn(index);
        if (from === workspace)
            return;
        this._state.shown.set(this._names[index], workspace);
        const taken = this._state.windows.get(rootOf(window));
        if (taken)
            taken.home = workspace;
        this.settle();
        if (!window)
            this._focus(index);
        else if (global.display.is_grabbed())
            window.raise();
        else
            window.activate(this._time());
        this._view.refresh();
        if (animate)
            this._view.slide(index, from, workspace, window);
    }

    // --- monitors come and go

    _plugged() {
        this._names = null;
        this._view?.stop();
        if (this._asking)
            GLib.source_remove(this._asking);
        this._asking = 0;
        let tries = TRIES;
        const ask = () => {
            const screens = this._screens.list();
            if (!screens.every(screen => screen.connector) && --tries > 0)
                return GLib.SOURCE_CONTINUE;
            this._asking = 0;
            this._names = nameMonitors(screens, [...this._state?.shown.keys() ?? []]);
            this._ready();
            return GLib.SOURCE_REMOVE;
        };
        this._asking = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ASK, ask);
    }

    // With one monitor nothing is changed and nothing is watched. What was known about a second one is kept for its return.
    _ready() {
        const several = this._names.length > 1;
        if (several) {
            takeOver(this._settings);
            this._start();
        }
        if (this._state || several)
            this.settle();
        else
            giveBack(this._settings); // from a session with more of them
        if (!several)
            this._stop();
    }

    _start() {
        if (this._running)
            return;
        this._running = true;
        this._view = new View(this);
        this._view.enable();
        const later = () => this._queue();
        wm.connectObject('active-workspace-changed', later, 'workspace-added', later, 'workspace-removed', later,
            'workspaces-reordered', later, this);
        this._mutter.connectObject('changed::workspaces-only-on-primary', later, this);
        const watch = window => window.connectObject('workspace-changed', later, 'position-changed', later,
            'size-changed', later, this);
        global.display.connectObject('window-created', (_, window) => watch(window), 'window-entered-monitor', later, this);
        global.display.list_all_windows().forEach(watch);

        const monitors = this;
        for (const name of KEYS)
            Main.wm.setCustomKeybindingHandler(name, MODES, (...args) => this._onKey(...args));
        this._injections = new InjectionManager();
        this._injections.overrideMethod(Main.wm.constructor.prototype, 'handleWorkspaceScroll', original => function (event) {
            const index = global.display.get_current_monitor();
            return monitors.isMain(index) ? original.call(this, event) : monitors._onScroll(index, event);
        });
    }

    _stop() {
        if (!this._running)
            return;
        this._running = false;
        wm.disconnectObject(this);
        this._mutter.disconnectObject(this);
        global.display.disconnectObject(this);
        global.display.list_all_windows().forEach(window => window.disconnectObject(this));
        this._injections?.clear();
        for (const name of KEYS)
            Main.wm.setCustomKeybindingHandler(name, MODES, Main.wm._showWorkspaceSwitcher.bind(Main.wm));
        if (this._later)
            global.compositor.get_laters().remove(this._later);
        if (this._scrolled)
            GLib.source_remove(this._scrolled);
        this._later = this._scrolled = 0;
        this._view.disable();
        this._view = null;
    }

    // --- keeping windows where they have to be

    // before windows are shown or hidden for the next frame
    _queue() {
        this._later ||= global.compositor.get_laters().add(Meta.LaterType.RESIZE, () => {
            this._later = 0;
            this.settle();
            return GLib.SOURCE_REMOVE;
        });
    }

    settle() {
        if (!this._names)
            return; // until the new monitors are known
        if (Meta.prefs_get_workspaces_only_on_primary()) {
            this._state = null; // the user wants it so: then this has nothing to do
            return;
        }
        const last = this._state;
        const now = {
            workspaces: allWorkspaces(), active: wm.get_active_workspace(), monitors: this._names,
            primary: this._names[Main.layoutManager.primaryIndex],
            windows: global.display.list_all_windows()
                .filter(window => isPlain(window) && !window.get_transient_for() && this._names[window.get_monitor()])
                .map(window => ({id: window, at: this._names[window.get_monitor()], real: window.get_workspace()})),
        };
        const focus = global.display.focus_window;
        const asked = focus && focus.get_user_time() > (this._times?.get(focus) ?? Infinity);
        const next = this._state = plan(last, now, asked ? rootOf(focus) : null);

        const undo = next.active !== now.active;
        if (undo)
            jump(next.active, this._time());
        const at = new Map(now.windows.map(window => [window.id, window.at]));
        for (const [window, entry] of this._sorted(next)) {
            window.change_workspace(entry.real);
            const before = last?.windows.get(window);
            if (before?.back && !entry.back || at.get(window) !== entry.at)
                this._bringBack(window, this._names.indexOf(entry.at), before?.place);
            entry.place = entry.back || before?.back ? before.place : this._placeOf(window);
        }

        if (last && last.active !== now.active)
            this._hideOthers();
        if (undo && asked)
            focus.activate(this._time());
        else if (last && next.active !== last.active && next.primary === last.primary && !asked)
            this._focus(Main.layoutManager.primaryIndex);
        this._times = new Map(global.display.list_all_windows().map(window => [window, window.get_user_time()]));
        if (last && [...next.shown].some(([key, workspace]) => key !== next.primary && last.shown.get(key) !== workspace))
            this._view?.refresh();
    }

    // The order matters: each window put on a workspace becomes the most recent one there.
    _sorted(state) {
        return [...state?.windows ?? []].sort(([a], [b]) => recent(a, b));
    }

    _time() {
        return global.display.get_current_time_roundtrip();
    }

    // Mutter gives the focus to the most recent window of a workspace, wherever it is and even if it is out of sight now.
    _focus(index) {
        if (global.display.is_grabbed())
            return;
        const active = wm.get_active_workspace();
        const visible = global.display.get_tab_list(Meta.TabList.NORMAL_ALL, active)
            .filter(window => window.located_on_workspace(active) && !window.minimized).sort(recent);
        const window = visible.findLast(w => w.get_monitor() === index) ?? (this.isMain(index) ? visible.at(-1) : null);
        if (!window)
            global.display.unset_input_focus(this._time());
        else if (window !== global.display.focus_window)
            window.focus(this._time());
    }

    // While GNOME slides the main monitor, Mutter puts off hiding windows. One it has just given the focus to, before
    // it came here, would stay in view on its monitor that long.
    _hideOthers() {
        const active = wm.get_active_workspace(), main = Main.layoutManager.primaryIndex;
        global.get_window_actors().filter(({visible, meta_window: window}) => visible && window.get_monitor() !== main &&
            isPlain(window) && window.get_workspace() !== active).forEach(actor => actor.hide());
    }

    _placeOf(window) {
        const rect = window.get_frame_rect();
        return rect.width && !window.get_maximized() && !window.is_fullscreen()
            ? toFraction(rect, window.get_work_area_current_monitor()) : null;
    }

    _bringBack(window, index, place) {
        if (window.get_monitor() !== index)
            window.move_to_monitor(index);
        if (place && !window.get_maximized() && !window.is_fullscreen()) {
            const {x, y, width, height} = fromFraction(place, Main.layoutManager.getWorkAreaForMonitor(index));
            window.move_resize_frame(false, x, y, width, height);
        }
    }

    // --- keyboard and mouse. A switch acts on the monitor with the pointer: that is where GNOME opens new windows
    // and what swipes go by, and an empty monitor has no focus to go by. Moving a window acts on the window's.

    _onKey(display, window, binding) {
        const [action,,, target] = binding.get_name().split('-');
        const moving = action === 'move' ? window : null;
        const index = moving ? moving.get_monitor() : display.get_current_monitor();
        if (this.isMain(index) || !Main.sessionMode.hasWorkspaces) {
            Main.wm._showWorkspaceSwitcher(display, window, binding);
            return;
        }
        if (moving?.is_always_on_all_workspaces())
            return;
        const workspace = target === 'last' ? wm.get_workspace_by_index(wm.n_workspaces - 1)
            : isNaN(target) ? this.shownOn(index).get_neighbor(Meta.MotionDirection[target.toUpperCase()])
                : wm.get_workspace_by_index(target - 1);
        if (!workspace)
            return;
        moving?.unstick();
        this.switchTo(index, workspace, moving);
        this._view.dots(index, workspace);
    }

    _onScroll(index, event) {
        if (event.type() !== Clutter.EventType.SCROLL)
            return Clutter.EVENT_PROPAGATE;
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        const {UP, DOWN, LEFT, RIGHT} = Clutter.ScrollDirection;
        const step = {[UP]: -1, [DOWN]: 1, [LEFT]: rtl ? 1 : -1, [RIGHT]: rtl ? -1 : 1}[event.get_scroll_direction()];
        if (!step)
            return Clutter.EVENT_PROPAGATE;
        if (this._scrolled)
            return Clutter.EVENT_STOP;
        const workspace = wm.get_workspace_by_index(this.shownOn(index).index() + step);
        if (workspace)
            this.switchTo(index, workspace);
        this._scrolled = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SCROLL_PAUSE, () => {
            this._scrolled = 0;
            return GLib.SOURCE_REMOVE;
        });
        return Clutter.EVENT_STOP;
    }

    // --- across a screen lock. Workspaces are kept by position: nobody moves them while the screen is locked.

    _save() {
        if (!this._state)
            return;
        const {shown, windows, monitors, primary, active, workspaces} = this._state;
        this._settings.set_string('state', JSON.stringify({
            process: PROCESS, count: workspaces.length, active: workspaces.indexOf(active), primary, monitors,
            shown: [...shown].map(([key, workspace]) => [key, workspaces.indexOf(workspace)]),
            windows: [...windows].map(([window, {at, home, real, back, place}]) => ({
                id: window.get_id(), at, home: workspaces.indexOf(home), real: workspaces.indexOf(real), back, place,
            })),
        }));
    }

    _load() {
        const workspaces = allWorkspaces();
        const open = new Map(global.display.list_all_windows().map(window => [window.get_id(), window]));
        const workspace = index => {
            if (!workspaces[index])
                throw new Error('no such workspace');
            return workspaces[index];
        };
        try {
            const saved = JSON.parse(this._settings.get_string('state') || 'null');
            if (saved?.process !== PROCESS || saved.count !== workspaces.length)
                return null;
            return {
                workspaces, active: workspace(saved.active), primary: saved.primary, monitors: saved.monitors,
                shown: new Map(saved.shown.map(([key, index]) => [key, workspace(index)])),
                windows: new Map(saved.windows.filter(({id}) => open.has(id)).map(({id, at, home, real, back, place}) =>
                    [open.get(id), {at, home: workspace(home), real: workspace(real), back, place}])),
            };
        } catch (e) {
            console.warn(`Spaces: what the monitors showed is unreadable, starting afresh: ${e.message}`);
            return null;
        }
    }
}
