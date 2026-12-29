// SPDX-License-Identifier: GPL-2.0-or-later
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Indicator} from './indicator.js';
import {Modules} from './modules.js';
import {MODULES} from './modules/index.js';
import {restore, takeOver} from './ownership.js';
import {Report} from './report.js';
import {Session} from './session.js';
import {Shelf} from './shelf.js';
import {Theme} from './ui/theme.js';
import {Workspaces} from './workspaces.js';

export default class SpacesExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._sync();
        this._workspaces = new Workspaces(this._settings, () => {
            this._indicator?.update();
            this._shelf?.update();
        });
        this._injections = new InjectionManager();
        // One-window apps (Spotify) cannot open a second window: bring the open one here instead.
        // Ubuntu Dock's workspace-isolated activate() ends up here too.
        // shortcut: no "new-window" action means one-window; without dock isolation a click still jumps
        this._injections.overrideMethod(Shell.App.prototype, 'open_new_window', original => function (workspace) {
            const here = global.workspace_manager.get_active_workspace();
            const windows = this.get_windows().filter(w => !w.skip_taskbar);
            const canOpen = this.app_info?.list_actions().includes('new-window') ||
                this.action_group?.has_action('app.new-window');
            if (canOpen || !windows.length || windows.some(w => w.is_on_all_workspaces() || w.get_workspace() === here)) {
                original.call(this, workspace);
                return;
            }
            windows.forEach(w => w.change_workspace(here));
            Main.activateWindow(windows[0]);
        });
        this._report = new Report();
        let restoring = false;
        this._session = new Session(this._workspaces, this._settings,
            this.getSettings('org.gnome.shell.extensions.spaces.profiles'), () => {
                this._report.show(this._session);
                if (this._session.running !== restoring)
                    this._indicator.update(); // offers Stop, or no longer
                restoring = this._session.running;
            }, path => Main.notifyError('A damaged profile was set aside', `The file is kept as ${path}`));
        this._indicator = new Indicator(this._workspaces, this._session);
        // claimed even when the option is off, so turning it on later waits for the next login
        if (this._session.newLogin && this._settings.get_boolean('auto-restore'))
            this._session.restoreAtLogin();
        else
            this._session.claimLogin();
        this._shelf = new Shelf(this._workspaces, {
            rename: index => this._indicator.renameCurrent(index),
            delete: index => this._indicator.deleteCurrent(index),
        });
        this._indicator.update();
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'left');

        // unbound by default; names match the schema keys
        this._keys = {
            'new-workspace': () => this._workspaces.create(),
            'rename-workspace': () => this._indicator.renameCurrent(),
            'delete-workspace': () => this._indicator.deleteCurrent(),
            'reorder-workspace-left': () => this._indicator.moveCurrent(-1),
            'reorder-workspace-right': () => this._indicator.moveCurrent(1),
        };
        for (const [name, handler] of Object.entries(this._keys)) {
            Main.wm.addKeybinding(name, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, handler);
        }

        this._theme = new Theme(this._settings);
        this._modules = new Modules(this._settings, MODULES, {
            extension: this,
            settings: name => this.getSettings(`org.gnome.shell.extensions.spaces.${name}`),
            theme: this._theme,
            workspaces: this._workspaces,
            session: this._session,
            indicator: this._indicator,
            shelf: this._shelf,
            module: name => this._modules.get(name),
        });
        this._session.homeOf = (workspace, window) => {
            const seen = window && this._modules.get('monitors')?.homeOf(window) || workspace;
            return this._modules.get('flow')?.homeOf(seen) ?? seen;
        };
        this._session.placeFor = (workspace, monitor) => this._modules.get('monitors')?.realOn(monitor, workspace) ?? workspace;
        this._modules.start();

        this._settings.connectObject('changed::manage-workspaces', () => {
            this._sync();
            this._workspaces.reload();
        }, this);
    }

    // In disable(): the user turned Spaces off or removed it. It is neither the screen lock, nor GNOME restarting it
    // because an extension that was enabled earlier went off.
    get _leaving() {
        return !Main.sessionMode.isLocked && Main.extensionManager.lookup(this.uuid)?.state === ExtensionState.DEACTIVATING;
    }

    // For the disable() of a module that takes something from GNOME: whether to give it back now.
    switchedOff(module) {
        return !this._settings.get_boolean(`module-${module}`) || this._leaving;
    }

    // Runs on every screen lock too, so it must not revert GNOME settings:
    // going back to dynamic workspaces would delete the empty ones.
    disable() {
        // removed through GNOME, which leaves it in the list of enabled ones: the last chance to put the settings back
        const removed = this._leaving && Main.extensionManager.lookup(this.uuid).enabled;
        this._settings.disconnectObject(this);
        this._modules.destroy();
        this._theme.destroy();
        this._modules = this._theme = null;
        this._injections.clear();
        this._injections = null;
        Object.keys(this._keys).forEach(name => Main.wm.removeKeybinding(name));
        this._session.destroy();
        this._report.destroy();
        this._shelf.destroy();
        this._workspaces.destroy();
        this._indicator.destroy();
        if (removed)
            restore(this._settings);
        this._session = this._report = this._keys = this._shelf = this._workspaces = this._indicator = this._settings = null;
    }

    _sync() {
        if (this._settings.get_boolean('manage-workspaces'))
            takeOver(this._settings, global.workspace_manager.n_workspaces);
        else
            restore(this._settings);
    }
}
