// SPDX-License-Identifier: GPL-2.0-or-later
// A window that goes fullscreen gets a workspace of its own, next to the one it was on, and goes back when
// it leaves fullscreen or closes. The temporary workspaces are written down, because a screen lock turns
// this off in between and a logout keeps the workspace but not the window.
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {appOf, byId} from './assign.js';
import {busy} from './recent.js';

const SETTLE = 400; // ms: GNOME's own animation is over, and a video toggled by accident is back
const MAX_WORKSPACES = 36; // Mutter's limit

export class FullscreenWorkspaces {
    constructor({workspaces, session, module}, settings) {
        this._module = module;
        this._workspaces = workspaces;
        this._session = session;
        this._settings = settings;
        this._timers = new Map(); // window -> source id
        this._records = []; // {id, origin: workspace ids, window: window id}
    }

    enable() {
        this._records = this._settings.get_value('temporary-workspaces').deepUnpack()
            .map(([id, origin, window]) => ({id, origin, window}));
        global.display.connectObject('window-created', (_, window) => {
            this._watch(window);
            // apps that start fullscreen say so before there is anything to see
            let first = true;
            window.connectObject('shown', () => {
                if (first)
                    this._queue(window);
                first = false;
            }, this);
        }, this);
        const windows = global.display.list_all_windows();
        windows.forEach(window => this._watch(window));
        // what happened while this was off
        for (const record of [...this._records]) {
            const window = windows.find(w => w.get_id() === record.window);
            if (!window || !byId(this._workspaces, record.id))
                this._close(record, null);
            else if (!window.is_fullscreen())
                this._queue(window);
        }
    }

    // On a lock everything stays as it is. When switched off, the windows go home.
    disable() {
        global.display.disconnectObject(this);
        this._timers.forEach(id => GLib.source_remove(id));
        this._timers.clear();
        const windows = global.display.list_all_windows();
        windows.forEach(window => window.disconnectObject(this));
        if (Main.sessionMode.isLocked)
            return;
        for (const record of [...this._records])
            this._close(record, windows.find(w => w.get_id() === record.window) ?? null);
    }

    isTemporary(workspace) {
        return !!this._recordOf(workspace);
    }

    // the workspace the window in a temporary one came from; any other workspace is its own home
    homeOf(workspace) {
        const record = this._recordOf(workspace);
        return record ? byId(this._workspaces, record.origin) ?? workspace : workspace;
    }

    _recordOf(workspace) {
        const id = workspace && workspace.index() >= 0 ? this._workspaces.id(workspace.index()) : '';
        return id ? this._records.find(r => r.id === id) : undefined;
    }

    _save() {
        this._settings.set_value('temporary-workspaces', new GLib.Variant('a(sst)',
            this._records.map(r => [r.id, r.origin, r.window])));
    }

    _watch(window) {
        window.connectObject(
            'notify::fullscreen', () => this._queue(window),
            'unmanaged', () => {
                this._cancel(window);
                const record = this._records.find(r => r.window === window.get_id());
                if (record)
                    this._close(record, null);
            }, this);
    }

    _cancel(window) {
        if (this._timers.has(window))
            GLib.source_remove(this._timers.get(window));
        this._timers.delete(window);
    }

    // acts on the state a window has settled in, however often it changed
    _queue(window) {
        this._cancel(window);
        this._timers.set(window, GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE, () => {
            if (busy())
                return GLib.SOURCE_CONTINUE;
            this._timers.delete(window);
            const record = this._records.find(r => r.window === window.get_id());
            if (record && !window.is_fullscreen())
                this._close(record, window);
            else if (!record && window.is_fullscreen())
                this._open(window);
            return GLib.SOURCE_REMOVE;
        }));
    }

    _open(window) {
        const ws = this._workspaces;
        const from = window.get_workspace();
        if (!ws.active || ws.count >= MAX_WORKSPACES || this._session.running || !from ||
            window.window_type !== Meta.WindowType.NORMAL || window.get_transient_for() ||
            window.is_on_all_workspaces() || !window.get_frame_rect().width || this._elsewhere(window))
            return;
        const origin = this.homeOf(from);
        const own = global.workspace_manager.append_new_workspace(false, global.get_current_time());
        ws.move(own.index(), from.index() + 1);
        ws.rename(own, appOf(window)?.get_name() ?? '');
        this._records.push({id: ws.id(own.index()), origin: ws.id(origin.index()), window: window.get_id()});
        this._save();
        this._take(window, from, own);
    }

    // shortcut: not on a second monitor with a workspace of its own, until temporary workspaces know about monitors
    _elsewhere(window) {
        return !(this._module('monitors')?.isMain(window.get_monitor()) ?? true);
    }

    // window: the one to bring home, null if it is gone
    _close(record, window) {
        this._records.splice(this._records.indexOf(record), 1);
        this._save();
        const own = byId(this._workspaces, record.id);
        if (!own || !this._workspaces.active)
            return;
        const index = own.index();
        // where it came from; if that was deleted, its windows are now to the left
        const home = byId(this._workspaces, record.origin) ?? this._workspaces.workspace(index ? index - 1 : 1);
        if (!home)
            return;
        if (window?.get_workspace() === own)
            this._take(window, own, home);
        this._module('monitors')?.settle(); // the active workspace may just have changed: then it says where windows belong
        // Windows the user put here in the meantime keep the workspace; then it is a normal one from now on. Those of
        // another monitor are here only because of the module Monitors.
        if (own.list_windows().some(w => !w.is_on_all_workspaces() && this._session.homeOf(own, w) === own))
            return;
        if (own.active)
            home.activate(global.get_current_time());
        this._workspaces.remove(own.index());
    }

    // GNOME's own "move window to workspace": the window stays put on screen while the workspaces slide
    _take(window, from, to) {
        if (from.active)
            Main.wm.actionMoveWindow(window, to);
        else
            window.change_workspace(to);
    }
}
