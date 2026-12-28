// SPDX-License-Identifier: GPL-2.0-or-later
// Workspaces in GNOME's search. Apps stay the first answer, so typing an app name and Enter does what it did.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {byId} from './assign.js';
import {findWorkspaces} from './logic.js';

export class WorkspaceSearch {
    constructor(workspaces) {
        this._workspaces = workspaces;
        this.id = 'spaces-workspaces';
        this.isRemoteProvider = false;
        this.canLaunchSearch = false;
    }

    enable() {
        Main.overview.searchController.addProvider(this);
        this._added = true;
    }

    disable() {
        if (this._added)
            Main.overview.searchController.removeProvider(this);
        this._added = false;
    }

    // what GNOME's search asks of a provider; a result id is the workspace's id
    async getInitialResultSet(terms) {
        const all = Array.from({length: this._workspaces.count}, (_, i) => this._workspaces.name(i));
        return findWorkspaces(all, terms).map(i => this._workspaces.id(i));
    }

    getSubsearchResultSet(_, terms) {
        return this.getInitialResultSet(terms);
    }

    filterResults(results, max) {
        return results.slice(0, max);
    }

    async getResultMetas(ids) {
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        return ids.map(id => ({
            id,
            name: this._workspaces.nameOf(byId(this._workspaces, id)),
            createIcon: size => new St.Icon({
                icon_name: 'view-grid-symbolic', icon_size: Math.round(size / 2),
                width: size * scaleFactor, height: size * scaleFactor, x_align: Clutter.ActorAlign.CENTER,
            }),
        }));
    }

    activateResult(id) {
        byId(this._workspaces, id)?.activate(global.get_current_time());
    }
}
