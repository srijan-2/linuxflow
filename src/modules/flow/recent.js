// SPDX-License-Identifier: GPL-2.0-or-later
// Which workspaces were used last: back and forth between two, and an order by recent use.
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DWELL = 5; // s in a workspace before it counts as used

// Workspace objects, latest first. Objects, because positions change. Outlives disable(), so that
// "back" still works after the screen was locked.
let history = [];

export class Recent {
    enable() {
        this._note();
        global.workspace_manager.connectObject('active-workspace-changed', () => this._note(), this);
    }

    disable() {
        global.workspace_manager.disconnectObject(this);
    }

    back() {
        this._note(); // also forgets removed ones
        history[1]?.activate(global.get_current_time());
    }

    _note() {
        const manager = global.workspace_manager;
        const all = Array.from({length: manager.n_workspaces}, (_, i) => manager.get_workspace_by_index(i));
        const active = manager.get_active_workspace();
        history = [active, ...history.filter(w => w !== active && all.includes(w))];
    }
}

// true while the user is in the middle of something that moving workspaces around would disturb
export const busy = () => Main.actionMode !== Shell.ActionMode.NORMAL || global.display.is_grabbed() ||
    !!Main.wm._workspaceAnimation?.gestureActive;

export class RecentOrder {
    // isTemporary(workspace): fullscreen workspaces stay where they are
    constructor({workspaces, session}, isTemporary) {
        this._workspaces = workspaces;
        this._session = session;
        this._isTemporary = isTemporary;
    }

    enable() {
        global.workspace_manager.connectObject('active-workspace-changed', () => this._wait(), this);
        this._wait();
    }

    disable() {
        global.workspace_manager.disconnectObject(this);
        this._stop();
    }

    _stop() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    _wait() {
        this._stop();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, DWELL, () => {
            if (busy() || this._session.running)
                return GLib.SOURCE_CONTINUE; // later
            this._timer = 0;
            const {activeIndex} = this._workspaces;
            if (activeIndex > 0 && !this._isTemporary(this._workspaces.workspace(activeIndex)))
                this._workspaces.move(activeIndex, 0);
            return GLib.SOURCE_REMOVE;
        });
    }
}
