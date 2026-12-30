// SPDX-License-Identifier: GPL-2.0-or-later
// Flow: getting around between workspaces, apps and windows. Each part is a class with the module contract.
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {AppOverview} from './flow/appOverview.js';
import {Assign, appOf} from './flow/assign.js';
import {EdgeDrag} from './flow/edge.js';
import {FullscreenWorkspaces} from './flow/fullscreen.js';
import {Recent, RecentOrder} from './flow/recent.js';
import {WorkspaceSearch} from './flow/search.js';
import {Toast} from './flow/toast.js';

export class Flow {
    constructor(context) {
        this._context = context;
        this._parts = new Map(); // settings key -> running part
        this._keys = [];
    }

    enable() {
        const {workspaces} = this._context;
        const settings = this._settings = this._context.settings('flow');
        this._toast = new Toast(this._context.theme);
        this._overview = new AppOverview(workspaces, this._context.theme);
        this._recent = new Recent();
        this._recent.enable();

        const make = {
            'edge-drag': () => new EdgeDrag(workspaces, () => this._context.module('monitors')),
            'workspace-search': () => new WorkspaceSearch(workspaces),
            'assign-apps': () => new Assign(this._context, settings),
            'fullscreen-workspaces': () => new FullscreenWorkspaces(this._context, settings),
            'recent-order': () => new RecentOrder(this._context, w => this.homeOf(w) !== w),
        };
        for (const [key, create] of Object.entries(make)) {
            const sync = () => {
                this._stop(key);
                if (settings.get_boolean(key)) {
                    const part = create();
                    this._parts.set(key, part);
                    part.enable();
                }
            };
            settings.connectObject(`changed::${key}`, sync, this);
            sync();
        }

        this._bind('recent-workspace', () => this._recent.back());
        this._bind('app-overview', () => {
            if (!this._overview.toggle())
                this._toast.show('view-grid-symbolic', 'Focus a window first to see its app’s windows');
        }, Shell.ActionMode.NORMAL | Shell.ActionMode.POPUP);
        this._bind('assign-app', () => this._assignFocused());
        this._bind('toggle-sticky', () => this._toggleSticky());
    }

    disable() {
        this._keys.forEach(name => Main.wm.removeKeybinding(name));
        this._keys = [];
        this._settings?.disconnectObject(this);
        [...this._parts.keys()].forEach(key => this._stop(key));
        this._recent?.disable();
        this._overview?.destroy();
        this._toast?.destroy();
    }

    // The lasting workspace a window belongs to: behind a temporary fullscreen workspace, the one it came from.
    homeOf(workspace) {
        return this._parts.get('fullscreen-workspaces')?.homeOf(workspace) ?? workspace;
    }

    // Whether the app's new windows always open on this workspace; null while assignments are turned off
    isAssigned(app, workspace) {
        return this._parts.get('assign-apps')?.has(app, workspace) ?? null;
    }

    toggleAssigned(app, workspace) {
        this._parts.get('assign-apps')?.toggleApp(app, workspace);
    }

    _stop(key) {
        const part = this._parts.get(key);
        this._parts.delete(key);
        part?.disable();
    }

    _bind(name, handler, modes = Shell.ActionMode.NORMAL) {
        Main.wm.addKeybinding(name, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, modes, handler);
        this._keys.push(name);
    }

    _assignFocused() {
        const assign = this._parts.get('assign-apps');
        const done = assign?.toggle(global.display.focus_window);
        if (done) {
            this._toast.show('view-pin-symbolic', done.workspace
                ? `New ${done.app.get_name()} windows open on ${this._context.workspaces.nameOf(done.workspace)}`
                : `${done.app.get_name()} opens on any workspace again`);
        } else {
            this._toast.show('dialog-information-symbolic', assign ? 'No app window has the focus' : 'App assignments are turned off');
        }
    }

    _toggleSticky() {
        const window = global.display.focus_window;
        // always_on: docks, and windows on a second screen that has no workspaces
        if (!window || window.is_always_on_all_workspaces()) {
            this._toast.show('dialog-information-symbolic', 'This window cannot be pinned');
            return;
        }
        const name = appOf(window)?.get_name() ?? window.title ?? 'Window';
        if (window.is_on_all_workspaces()) {
            window.unstick();
            this._toast.show('view-pin-symbolic', `${name} stays on ${this._context.workspaces.nameOf(window.get_workspace())}`);
        } else {
            window.stick();
            this._toast.show('view-pin-symbolic', `${name} is on all workspaces`);
        }
    }
}
