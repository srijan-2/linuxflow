// SPDX-License-Identifier: GPL-2.0-or-later
// Saves the open windows and puts them back. Never closes a window or starts an app that has one.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {assign, fromFraction, match, parse, toFraction} from './layout.js';

const SETTLE = 1500; // ms without new windows before an app's windows are placed
const TIMEOUT = 30000; // ms an app gets to show its windows
const VERIFY = 600; // ms a window gets to obey before it is checked
// ms after login before an automatic restore, so apps that autostart show up and are not started twice
// shortcut: an autostarted app slower than this is asked to start again; raise it if that happens
const LOGIN_DELAY = 10000;

export class Session {
    // onChange() follows every change of .entries or .running
    constructor(workspaces, onChange, timeout = TIMEOUT) {
        this._workspaces = workspaces;
        this._onChange = onChange;
        this._timeout = timeout;
        this._timers = new Set();
        this.entries = []; // {app, workspace (name), status: waiting|exact|partial|failed|stopped, detail}
        this.running = false;
        this.path = GLib.build_filenamev([GLib.get_user_data_dir(), 'spaces', 'layout.json']);
    }

    destroy() {
        this._onChange = () => {};
        this.stop();
        this._finish(); // also drops a login restore that has not started
    }

    // True once per login: not after unlock or re-enable. The marker holds the Shell's process id,
    // because the runtime directory can outlive a logout while another session keeps it open.
    claimLogin() {
        const marker = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'spaces-login']);
        const pid = `${new Gio.Credentials().get_unix_pid()}`;
        try {
            if (new TextDecoder().decode(GLib.file_get_contents(marker)[1]) === pid)
                return false;
        } catch {
            // first login since boot
        }
        GLib.file_set_contents(marker, pid);
        return true;
    }

    restoreAtLogin() {
        this._login = this._after(LOGIN_DELAY, () => this.restore());
    }

    get exists() {
        return GLib.file_test(this.path, GLib.FileTest.EXISTS);
    }

    // null if there is none; a damaged file is set aside as .bak
    load() {
        if (!this.exists)
            return null;
        try {
            const [, bytes] = GLib.file_get_contents(this.path);
            return parse(new TextDecoder().decode(bytes));
        } catch (e) {
            console.warn(`Spaces: unreadable layout moved to ${this.path}.bak: ${e.message}`);
            Gio.File.new_for_path(this.path).move(Gio.File.new_for_path(`${this.path}.bak`),
                Gio.FileCopyFlags.OVERWRITE, null, null);
            return null;
        }
    }

    // returns {windows, unknown}: unknown ones are recorded but cannot be reopened
    save() {
        const ws = this._workspaces;
        const windows = this._windows().map(({window, app}) => {
            const area = window.get_work_area_current_monitor();
            return {
                appId: app?.get_id() ?? '',
                appName: app?.get_name() ?? window.get_wm_class() ?? 'Unknown app',
                wmClass: window.get_wm_class() ?? '',
                title: window.title ?? '',
                workspace: window.get_workspace().index(),
                rect: toFraction(window.get_frame_rect(), area),
                maximized: window.get_maximized(),
                fullscreen: window.is_fullscreen(),
                minimized: window.minimized,
                sticky: window.is_on_all_workspaces(),
            };
        });
        if (!windows.length)
            return {windows: 0, unknown: 0};
        const layout = {
            version: 1,
            savedAt: new Date().toISOString(),
            workspaces: Array.from({length: ws.count}, (_, i) => ({id: ws.id(i), name: ws.name(i)})),
            windows,
        };
        GLib.mkdir_with_parents(GLib.path_get_dirname(this.path), 0o700);
        // 0600 because window titles can be private; replace_contents is atomic
        Gio.File.new_for_path(this.path).replace_contents(JSON.stringify(layout, null, 1), null, false,
            Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        return {
            windows: windows.length,
            unknown: windows.filter(w => !this._lookup(w.appId)).length,
        };
    }

    restore() {
        this._cancel(this._login); // asked for by hand first: don't run twice
        const layout = this.running || !this._workspaces.active ? null : this.load();
        if (!layout)
            return false;

        const targets = this._prepareWorkspaces(layout.workspaces);
        this._pending = new Map(); // appId -> [{saved, entry}]
        this.entries = layout.windows.map(saved => {
            const workspace = targets[saved.workspace];
            const entry = {app: saved.appName || saved.appId, status: 'waiting', detail: '',
                workspace: this._workspaces.name(workspace)};
            if (!this._pending.has(saved.appId))
                this._pending.set(saved.appId, []);
            this._pending.get(saved.appId).push({saved: {...saved, workspace}, entry});
            return entry;
        });
        this.running = true;

        const open = this._windows();
        for (const [appId, items] of this._pending) {
            const app = this._lookup(appId);
            const mine = open.filter(w => w.app?.get_id() === appId);
            if (mine.length) {
                // adopt what is open; a running app is never asked for more windows
                this._place(appId, mine, 'the app is open with fewer windows');
            } else if (!app) {
                this._fail(appId, items, appId && !appId.startsWith('window:')
                    ? 'not installed' : 'this app cannot be reopened');
            } else {
                try {
                    app.launch(global.get_current_time(), -1, Shell.AppLaunchGpu.APP_PREF);
                } catch (e) {
                    this._fail(appId, items, `could not start: ${e.message}`);
                }
            }
        }

        this._deadline = this._after(this._timeout, () => this._settled(true));
        Shell.WindowTracker.get_default().connectObject('tracked-windows-changed', () => {
            this._cancel(this._settle);
            this._settle = this._after(SETTLE, () => this._settled(false));
        }, this);
        this._finishIfDone();
        this._onChange();
        return true;
    }

    stop() {
        if (!this.running)
            return;
        for (const entry of this.entries) {
            if (entry.status === 'waiting')
                entry.status = 'stopped';
        }
        this._finish();
        this._onChange();
    }

    _settled(last) {
        const open = this._windows();
        for (const [appId, items] of this._pending) {
            const mine = open.filter(w => w.app?.get_id() === appId);
            if (mine.length >= items.length || last && mine.length)
                this._place(appId, mine, 'no window appeared');
            else if (last)
                this._fail(appId, items, 'no window appeared');
        }
        this._finishIfDone();
        this._onChange();
    }

    _windows() {
        const tracker = Shell.WindowTracker.get_default();
        return global.display.list_all_windows()
            .filter(w => w.window_type === Meta.WindowType.NORMAL && !w.skip_taskbar)
            .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence())
            .map(window => ({window, app: tracker.get_window_app(window)}));
    }

    _lookup(appId) {
        return Shell.AppSystem.get_default().lookup_app(appId);
    }

    _prepareWorkspaces(saved) {
        const ws = this._workspaces;
        const targets = assign(saved, Array.from({length: ws.count}, (_, i) => ({id: ws.id(i), name: ws.name(i)})));
        const count = ws.count;
        while (ws.count <= Math.max(-1, ...targets))
            global.workspace_manager.append_new_workspace(false, global.get_current_time());
        targets.forEach((target, i) => {
            if (target >= count && saved[i].name !== `Workspace ${target + 1}`)
                ws.rename(ws.workspace(target), saved[i].name);
        });
        return targets;
    }

    _fail(appId, items, detail) {
        items.forEach(({entry}) => Object.assign(entry, {status: 'failed', detail}));
        this._pending.delete(appId);
    }

    _place(appId, open, missing) {
        const items = this._pending.get(appId);
        this._pending.delete(appId);
        const pairs = match(items.map(i => i.saved), open.map(({window}) => ({
            title: window.title, wmClass: window.get_wm_class(), workspace: window.get_workspace().index(),
        })));
        items.forEach(({saved, entry}, i) => {
            if (pairs.has(i))
                this._apply(open[pairs.get(i)].window, saved, entry);
            else
                Object.assign(entry, {status: 'failed', detail: missing});
        });
    }

    _apply(window, saved, entry, retry = true) {
        const manager = global.workspace_manager;
        const area = manager.get_active_workspace()
            .get_work_area_for_monitor(global.display.get_primary_monitor());
        const rect = fromFraction(saved.rect, area);

        if (saved.sticky) {
            window.stick();
        } else {
            window.unstick();
            window.change_workspace_by_index(saved.workspace, false);
        }
        if (window.minimized)
            window.unminimize();
        if (window.is_fullscreen())
            window.unmake_fullscreen();
        if (window.get_maximized())
            window.unmaximize(Meta.MaximizeFlags.BOTH);
        window.move_resize_frame(true, rect.x, rect.y, rect.width, rect.height);
        if (saved.maximized)
            window.maximize(saved.maximized);
        if (saved.fullscreen)
            window.make_fullscreen();
        if (saved.minimized)
            window.minimize();

        this._after(VERIFY, () => {
            const off = this._differences(window, saved, rect);
            if (off.length && retry) {
                this._apply(window, saved, entry, false);
                return;
            }
            Object.assign(entry, off.length
                ? {status: 'partial', detail: `${off.join(', ')} not restored`}
                : {status: 'exact', detail: ''});
            this._finishIfDone();
            this._onChange();
        });
    }

    _differences(window, saved, rect) {
        // closed while we waited
        if (!window.get_workspace())
            return ['window'];
        const off = [];
        if (saved.sticky ? !window.is_on_all_workspaces() : window.get_workspace().index() !== saved.workspace)
            off.push('workspace');
        if (window.get_maximized() !== saved.maximized || window.is_fullscreen() !== saved.fullscreen ||
            window.minimized !== saved.minimized)
            off.push('window state');
        // a maximised or fullscreen window has no rectangle of its own to check
        if (!saved.maximized && !saved.fullscreen) {
            const now = window.get_frame_rect();
            if (Math.abs(now.x - rect.x) > 2 || Math.abs(now.y - rect.y) > 2)
                off.push('position');
            if (Math.abs(now.width - rect.width) > 2 || Math.abs(now.height - rect.height) > 2)
                off.push('size');
        }
        return off;
    }

    _finishIfDone() {
        if (this.running && this.entries.every(e => e.status !== 'waiting'))
            this._finish();
    }

    _finish() {
        this.running = false;
        this._timers.forEach(id => GLib.source_remove(id));
        this._timers.clear();
        this._deadline = this._settle = null;
        Shell.WindowTracker.get_default().disconnectObject(this);
    }

    _after(ms, run) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timers.delete(id);
            run();
            return GLib.SOURCE_REMOVE;
        });
        this._timers.add(id);
        return id;
    }

    _cancel(id) {
        if (this._timers.delete(id))
            GLib.source_remove(id);
    }
}
