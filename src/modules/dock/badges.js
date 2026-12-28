// SPDX-License-Identifier: GPL-2.0-or-later
// Unread counts, progress and urgency that apps report over D-Bus (com.canonical.Unity.LauncherEntry).
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

import {appId, badge, readEntry} from './logic.js';

export class Badges {
    constructor(changed) {
        this._changed = changed; // called with an app id
        this._senders = new Map(); // bus name -> {watch, entries: Map(app id -> entry)}
        const bus = Gio.DBus.session;
        this._signal = bus.signal_subscribe(null, 'com.canonical.Unity.LauncherEntry', 'Update', null, null,
            Gio.DBusSignalFlags.NONE, (_, sender, _path, _iface, _name, data) => this._update(sender, data));
        // apps that use libunity only report while something owns this name, as Ubuntu Dock does too
        this._name = bus.own_name('com.canonical.Unity', Gio.BusNameOwnerFlags.ALLOW_REPLACEMENT, null, null);
    }

    destroy() {
        Gio.DBus.session.signal_unsubscribe(this._signal);
        Gio.DBus.session.unown_name(this._name);
        for (const {watch} of this._senders.values())
            Gio.DBus.session.unwatch_name(watch);
        this._senders.clear();
    }

    // the latest report wins if several programs speak for one app
    get(id) {
        let found;
        for (const {entries} of this._senders.values()) {
            const entry = entries.get(id);
            if (entry && !(found?.order > entry.order))
                found = entry;
        }
        return badge(found);
    }

    _update(sender, data) {
        if (data.get_type_string() !== '(sa{sv})')
            return;
        const [uri, properties] = data.deepUnpack();
        const id = appId(uri);
        if (!id || !Shell.AppSystem.get_default().lookup_app(id))
            return;
        if (!this._senders.has(sender)) {
            const watch = Gio.DBus.session.watch_name(sender, Gio.BusNameWatcherFlags.NONE, null, () => this._forget(sender));
            this._senders.set(sender, {watch, entries: new Map()});
        }
        const {entries} = this._senders.get(sender);
        entries.set(id, {...readEntry(entries.get(id), properties), order: this._order = (this._order ?? 0) + 1});
        this._changed(id);
    }

    _forget(sender) {
        const {watch, entries} = this._senders.get(sender) ?? {};
        if (!watch)
            return;
        Gio.DBus.session.unwatch_name(watch);
        this._senders.delete(sender);
        [...entries.keys()].forEach(id => this._changed(id));
    }
}
