// SPDX-License-Identifier: GPL-2.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {displayName, follow, load} from './model.js';

const MAX_WORKSPACES = 36; // Mutter's limit

export class Workspaces {
    constructor(settings, onChanged) {
        this._settings = settings;
        this._onChanged = onChanged;
        this._mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
        this._wm = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
        this._manager = global.workspace_manager;
        this._manager.connectObject(
            'workspace-added', () => this._refresh(),
            'workspace-removed', () => this._refresh(),
            'workspaces-reordered', () => this._refresh(),
            'active-workspace-changed', () => this._onChanged(), this);
        this._wm.connectObject('changed::workspace-names', () => this._adoptNames(), this);
        this.reload();
    }

    destroy() {
        this._manager.disconnectObject(this);
        this._wm.disconnectObject(this);
    }

    // Spaces only writes while it keeps the workspaces static; in dynamic mode GNOME
    // removes empty ones, which must not erase what is saved.
    get active() {
        return this._settings.get_boolean('manage-workspaces') &&
            !this._mutter.get_boolean('dynamic-workspaces');
    }

    get count() {
        return this._manager.n_workspaces;
    }

    get activeIndex() {
        return this._manager.get_active_workspace_index();
    }

    workspace(index) {
        return this._manager.get_workspace_by_index(index);
    }

    name(index) {
        return displayName(this._entries.get(this.workspace(index))?.name, index);
    }

    id(index) {
        return this._entries.get(this.workspace(index))?.id ?? '';
    }

    // null for a workspace that is on its way out
    nameOf(workspace) {
        return this._entries.has(workspace) ? this.name(workspace.index()) : null;
    }

    reload() {
        const saved = this._settings.get_value('workspaces').deepUnpack()
            .map(([id, name]) => ({id, name}));
        const entries = load(saved, this.count, this._wm.get_strv('workspace-names'),
            () => GLib.uuid_string_random());
        this._entries = new Map(entries.map((entry, i) => [this.workspace(i), entry]));
        this._save();
    }

    create() {
        if (!this.active || this.count >= MAX_WORKSPACES)
            return;
        const time = global.get_current_time();
        // switch only after appending: GNOME's overview errors if the switch comes before it has built the workspace
        this._manager.append_new_workspace(false, time).activate(time);
    }

    // Mutter moves the windows to the previous workspace (the next, for the first). Nothing is closed.
    remove(index) {
        if (this.active && this.count > 1)
            this._manager.remove_workspace(this.workspace(index), global.get_current_time());
    }

    move(from, to) {
        if (this.active && to >= 0 && to < this.count && to !== from)
            this._manager.reorder_workspace(this.workspace(from), to);
    }

    rename(workspace, name) {
        const entry = this._entries.get(workspace);
        if (!this.active || !entry)
            return;
        entry.name = name.trim();
        this._save();
    }

    _refresh() {
        const all = Array.from({length: this.count}, (_, i) => this.workspace(i));
        this._entries = follow(this._entries, all, () => GLib.uuid_string_random());
        this._save();
    }

    // names edited by another tool
    _adoptNames() {
        if (!this.active)
            return;
        const names = this._wm.get_strv('workspace-names');
        const entries = [...this._entries.values()];
        if (entries.every((e, i) => e.name === (names[i] ?? '')))
            return;
        entries.forEach((e, i) => (e.name = names[i] ?? ''));
        this._save();
    }

    _save() {
        if (this.active) {
            const entries = [...this._entries.values()];
            this._settings.set_value('workspaces',
                new GLib.Variant('a(ss)', entries.map(e => [e.id, e.name])));
            // mirrored so GNOME and other extensions show the same names
            this._wm.set_strv('workspace-names', entries.map(e => e.name));
        }
        this._onChanged();
    }
}
