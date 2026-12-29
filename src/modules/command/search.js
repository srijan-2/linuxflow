// SPDX-License-Identifier: GPL-2.0-or-later
// Files and settings through GNOME's own search providers (Files, Settings, Clocks…), the ones the user has left on in
// GNOME's search settings. Asynchronous: each keystroke cancels the last search, and an answer for an old query is dropped.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {loadRemoteSearchProviders} from 'resource:///org/gnome/shell/ui/remoteSearch.js';

const DEBOUNCE = 150; // ms of quiet before asking anybody
const TIMEOUT = 2000; // ms a provider gets
const EACH = 5;
const SKIP = ['org.gnome.Calculator.desktop', 'org.gnome.Software.desktop']; // ours is better; the other starts a heavy service

export class RemoteSearch {
    constructor() {
        this._timer = 0;
        this._cancel = null;
        this._providers = null;
    }

    destroy() {
        this.cancel();
        this._providers = null;
    }

    // GNOME's switches (disabled, disable-external) are applied by loadRemoteSearchProviders itself
    load() {
        try {
            const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.search-providers'});
            this._providers = loadRemoteSearchProviders(settings).filter(p => !SKIP.includes(p.id));
        } catch (e) {
            console.warn(`Spaces: command could not load search providers: ${e.message}`);
            this._providers = [];
        }
    }

    cancel() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._cancel?.cancel();
        this._cancel = null;
    }

    // deliver(items) is called once per provider that answers in time, and never for an older query
    query(text, deliver) {
        this.cancel();
        const terms = text.trim().split(/\s+/).filter(Boolean);
        if (!terms.length || !this._providers?.length)
            return;
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEBOUNCE, () => {
            this._timer = 0;
            const cancel = this._cancel = new Gio.Cancellable();
            const timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TIMEOUT, () => (cancel.cancel(), GLib.SOURCE_REMOVE));
            cancel.connect(() => GLib.source_remove(timeout));
            for (const provider of this._providers)
                this._ask(provider, terms, cancel, deliver);
            return GLib.SOURCE_REMOVE;
        });
    }

    async _ask(provider, terms, cancel, deliver) {
        try {
            const ids = await provider.getInitialResultSet(terms, cancel);
            if (cancel.is_cancelled() || !ids.length)
                return;
            const metas = await provider.getResultMetas(provider.filterResults(ids, EACH).slice(0, EACH), cancel);
            if (cancel.is_cancelled())
                return;
            deliver(metas.map((meta, i) => ({
                id: `${provider.id}:${meta.id}`, title: String(meta.name ?? ''), subtitle: meta.description ? String(meta.description) : '',
                icon: size => meta.createIcon(size), source: provider.appInfo.get_name(), score: 100 - i, usage: false, remote: true,
                run: () => provider.activateResult(meta.id, terms),
            })).filter(item => item.title));
        } catch (e) {
            console.warn(`Spaces: search provider ${provider.id} failed (${e.name})`); // its message may hold file names
        }
    }
}
