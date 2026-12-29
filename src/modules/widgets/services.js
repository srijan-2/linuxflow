// SPDX-License-Identifier: GPL-2.0-or-later
// Service status (J4): the systemd USER units and the local TCP ports the user typed in preferences. Units are read from
// the user's own systemd over D-Bus and followed by property signals (no polling, nothing is started or stopped). A
// port is tried on 127.0.0.1 only: connect, close at once, every 15 s, and only while the widget can be seen.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {after, Card, cancel} from './card.js';
import {unitState} from './logic.js';

Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');
Gio._promisify(Gio.SocketClient.prototype, 'connect_async', 'connect_finish');

const SD = 'org.freedesktop.systemd1';
const EVERY = 15000; // ms between two looks at the ports

const dbus = () => Gio.DBus.session;
const call = (path, iface, method, args, cancellable) => dbus().call(
    SD, path, iface, method, args, null, Gio.DBusCallFlags.NO_AUTO_START, 2000, cancellable);

// One subscription for all cards. systemd counts per connection, and this one is shared with the Shell and other
// extensions: "already subscribed" is fine, and then it is not ours to undo.
let users = 0;
let subscription = null; // resolves to whether the subscription is ours

const manager = method => call('/org/freedesktop/systemd1', `${SD}.Manager`, method, null, null);

function subscribe() {
    users++;
    subscription ??= manager('Subscribe').then(() => true, e => {
        if (Gio.DBusError.get_remote_error(e) === `${SD}.AlreadySubscribed`)
            return false;
        subscription = null; // try again next time
        throw e;
    });
    return subscription;
}

// Looks at the answer before it decides: a card is often replaced by another while Subscribe is still on its way.
function unsubscribe() {
    users--;
    subscription?.then(ours => {
        if (users || !subscription)
            return;
        subscription = null;
        if (ours)
            manager('Unsubscribe').catch(() => {});
    }, () => {});
}

export class Services extends Card {
    constructor(size, {units, ports}) {
        super('services', size);
        this._units = units;
        this._ports = ports;
        this._rows = new Map(); // key -> {state label}
        this._paths = new Map(); // unit path -> name
        this._subs = [];
        this._cancel = new Gio.Cancellable();
        this.actor.add_child(new St.Label({text: 'Services', style_class: 'sp-title', x_align: Clutter.ActorAlign.START}));
        this._list = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'sp-widget-list'});
        this.actor.add_child(this._list);
        const row = (key, name) => {
            const box = new St.BoxLayout({x_expand: true, style_class: 'sp-widget-event'});
            const label = new St.Label({text: name, style_class: 'sp-text', x_expand: true});
            label.clutter_text.ellipsize = 3;
            const state = new St.Label({text: '…', style_class: 'sp-soft'});
            box.add_child(label);
            box.add_child(state);
            this._list.add_child(box);
            this._rows.set(key, {state, name});
        };
        units.forEach(name => row(name, name));
        ports.forEach(port => row(port, `127.0.0.1:${port}`));
        if (!this._rows.size)
            this._list.add_child(new St.Label({text: 'Choose units and ports in Spaces preferences', style_class: 'sp-soft'}));
        if (units.length)
            this._watch();
    }

    _show(key, text, style = 'sp-soft') {
        const row = this._rows.get(key);
        if (!row)
            return;
        row.state.text = text;
        row.state.style_class = style;
        this.actor.accessible_name = `Services, ${[...this._rows.values()].map(r => `${r.name} ${r.state.text}`).join(', ')}`;
    }

    // ---- units: signals only ----

    async _watch() {
        const bus = dbus();
        try {
            await subscribe(); // without it no unit signals come
            if (this._cancel.is_cancelled())
                return;
            this._subs.push(bus.signal_subscribe(SD, `${SD}.Manager`, 'UnitNew', '/org/freedesktop/systemd1', null,
                Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _n, args) => {
                    if (this._units.includes(args.deepUnpack()[0]))
                        this._ask();
                }));
            this._subs.push(bus.signal_subscribe(SD, `${SD}.Manager`, 'UnitRemoved', '/org/freedesktop/systemd1', null,
                Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _n, args) => {
                    const [name] = args.deepUnpack();
                    if (this._rows.has(name))
                        this._show(name, 'not loaded');
                }));
            this._subs.push(bus.signal_subscribe(SD, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', null,
                `${SD}.Unit`, Gio.DBusSignalFlags.NONE, (_c, _s, path, _i, _n, args) => {
                    const name = this._paths.get(path);
                    if (name)
                        this._read(name, args.recursiveUnpack()[1]);
                }));
        } catch (e) {
            if (!this._cancel.is_cancelled()) {
                this._units.forEach(name => this._show(name, 'unavailable'));
                console.warn(`Spaces: cannot reach the user's systemd: ${e.message}`);
            }
            return;
        }
        this._ask();
    }

    // One question about all units at a time; if something came up meanwhile, once more. Never read a unit by its path:
    // that makes systemd load it, and drop it again, and say so, which would be the next reason to read it, for ever.
    async _ask() {
        this._again = this._asking;
        if (this._asking)
            return;
        this._asking = true;
        try {
            const [found] = (await call('/org/freedesktop/systemd1', `${SD}.Manager`, 'ListUnitsByPatterns',
                new GLib.Variant('(asas)', [[], this._units.map(name => name.replaceAll('\\', '\\\\'))]), this._cancel)).deepUnpack();
            const loaded = new Map(found.map(([name, , , ActiveState, SubState, , path]) => [name, {ActiveState, SubState, path}]));
            for (const name of this._units) {
                const unit = loaded.get(name);
                if (unit) {
                    this._paths.set(unit.path, name);
                    this._read(name, unit);
                } else {
                    this._show(name, 'not loaded'); // UnitNew tells us when it is
                }
            }
        } catch (e) {
            if (!this._cancel.is_cancelled())
                this._units.forEach(name => this._show(name, 'unavailable'));
        }
        this._asking = false;
        if (this._again && !this._cancel.is_cancelled())
            this._ask();
    }

    _read(name, props) {
        const row = this._rows.get(name);
        if (!row || typeof props.ActiveState !== 'string')
            return; // a signal about another property
        row.sub = props.SubState ?? row.sub;
        const {text, good} = unitState(props.ActiveState, row.sub);
        this._show(name, text, good ? 'sp-accent' : props.ActiveState === 'failed' ? 'sp-title' : 'sp-soft');
    }

    // ---- ports: every 15 s while seen ----

    start() {
        if (!this._ports.length)
            return;
        this._look = new Gio.Cancellable();
        this._check(this._look);
    }

    stop() {
        this._look?.cancel();
        this._look = null;
        cancel(this._timer);
        this._timer = null;
    }

    async _check(cancellable) {
        await Promise.all(this._ports.map(async port => {
            const client = new Gio.SocketClient({timeout: 2, enable_proxy: false});
            let open = false;
            try {
                const connection = await client.connect_async(Gio.InetSocketAddress.new_from_string('127.0.0.1', port), cancellable);
                connection.close(null);
                open = true;
            } catch (e) {
                if (cancellable.is_cancelled())
                    return;
            }
            this._show(port, open ? 'open' : 'closed', open ? 'sp-accent' : 'sp-soft');
        }));
        if (!cancellable.is_cancelled())
            this._timer = after(EVERY, () => this._check(cancellable));
    }

    destroy() {
        this._cancel.cancel();
        this._subs.forEach(id => dbus().signal_unsubscribe(id));
        this._subs = [];
        if (this._units.length)
            unsubscribe();
        super.destroy();
    }
}
