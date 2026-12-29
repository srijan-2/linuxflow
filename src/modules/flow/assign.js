// SPDX-License-Identifier: GPL-2.0-or-later
// Apps that belong to a workspace: their new windows open there. Rules are app id -> workspace id,
// so they survive renaming and reordering; a rule whose workspace is gone does nothing until it is changed.
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {WindowMenu} from 'resource:///org/gnome/shell/ui/windowMenu.js';

// null for windows without an app that could be recognised next time
export function appOf(window) {
    const app = window && Shell.WindowTracker.get_default().get_window_app(window);
    return app && !app.is_window_backed() ? app : null;
}

// the workspace with this id, null if it is gone
export function byId(workspaces, id) {
    const index = id ? Array.from({length: workspaces.count}, (_, i) => workspaces.id(i)).indexOf(id) : -1;
    return index < 0 ? null : workspaces.workspace(index);
}

export class Assign {
    constructor({workspaces, session, module}, settings) {
        this._workspaces = workspaces;
        this._session = session;
        this._module = module;
        this._settings = settings;
    }

    enable() {
        global.display.connectObject('window-created', (_, window) => this._watch(window), this);
        this._injections = new InjectionManager();
        if (WindowMenu?.prototype?._buildMenu) {
            const assign = this;
            this._injections.overrideMethod(WindowMenu.prototype, '_buildMenu', original => function (window) {
                original.call(this, window);
                assign._extendMenu(this, window);
            });
        }
    }

    disable() {
        this._injections?.clear();
        global.display.disconnectObject(this);
        for (const window of global.display.list_all_windows())
            window.disconnectObject(this);
    }

    get _rules() {
        return this._settings.get_value('assignments').deepUnpack();
    }

    _workspaceFor(app) {
        const id = app && this._rules[app.get_id()];
        return byId(this._workspaces, id);
    }

    // Assigns the app to the workspace, or takes the assignment back if that is what it already is.
    // Returns {app, workspace} with workspace null when taken back, or null if there is no app to assign.
    toggle(window) {
        const app = appOf(window);
        return app && (window.is_on_all_workspaces() ? this.toggleApp(app, global.workspace_manager.get_active_workspace())
            : this.toggleApp(app, window.get_workspace(), window));
    }

    has(app, workspace, window) {
        return this._workspaceFor(app) === this._session.homeOf(workspace, window);
    }

    // window: the one the workspace is that of, if it is about one
    toggleApp(app, on, window) {
        const workspace = this._session.homeOf(on, window);
        const rules = this._rules;
        const remove = this.has(app, on, window);
        if (remove)
            delete rules[app.get_id()];
        else
            rules[app.get_id()] = this._workspaces.id(workspace.index());
        this._settings.set_value('assignments', new GLib.Variant('a{ss}', rules));
        return {app, workspace: remove ? null : workspace};
    }

    // A Wayland window has no app or parent yet when it is created. Both are there when it gets its class,
    // and at the latest when it is shown. Some apps (Spotify) are only recognisable even later.
    _watch(window) {
        window.connectObject(
            'notify::wm-class', () => this._place(window),
            'shown', () => {
                this._place(window);
                if (appOf(window))
                    window.disconnectObject(this);
            }, this);
        if (window.get_wm_class())
            this._place(window); // X11
    }

    _place(window) {
        // a layout being restored decides by itself where windows go
        if (this._session.running || window.is_on_all_workspaces() || !window.get_workspace())
            return;
        const parent = window.get_transient_for();
        const target = this._workspaceFor(appOf(window));
        if (!target)
            return;
        if (parent) {
            if (parent.get_workspace() && !parent.is_on_all_workspaces())
                window.change_workspace(parent.get_workspace());
            return;
        }
        window.disconnectObject(this); // once: from here on it is the user's to move
        const index = window.get_monitor();
        const place = this._session.placeFor(target, index);
        if (window.get_workspace() === place)
            return;
        window.change_workspace(place);
        if (!this._settings.get_boolean('assign-follow'))
            return;
        // Only once the window has content: then it slides in with its workspace,
        // and GNOME's animation does not trip over a window that turns up half way.
        const follow = () => {
            window.disconnectObject(this);
            const monitors = this._module('monitors');
            if (monitors && !monitors.isMain(index))
                monitors.switchTo(index, target, window);
            else
                target.activate_with_focus(window, global.get_current_time());
        };
        if (window.get_frame_rect().width)
            follow();
        else
            window.connectObject('size-changed', follow, this);
    }

    _extendMenu(menu, window) {
        const app = appOf(window);
        if (!app || window.is_on_all_workspaces())
            return;
        const workspace = this._session.homeOf(window.get_workspace(), window);
        const item = menu.addAction(`Always Open on “${this._workspaces.nameOf(workspace)}”`, () => this.toggle(window));
        if (this._workspaceFor(app) === workspace)
            item.setOrnament(PopupMenu.Ornament.CHECK);
        menu.moveMenuItem(item, menu.numMenuItems - 3); // above the last separator and Close
    }
}
