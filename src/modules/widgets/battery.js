// SPDX-License-Identifier: GPL-2.0-or-later
// Battery (J1): time left or until full, power draw, from UPower's own signals. No timer at all. Says so without a battery.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

import {IFACE, PATH, readBattery} from '../control/battery.js';
import {Card} from './card.js';

export class Battery extends Card {
    constructor(size, theme) {
        super('battery', size, theme);
        this._icon = new St.Icon({icon_name: 'battery-symbolic', style_class: 'sp-text sp-widget-icon'});
        this._title = new St.Label({style_class: 'sp-title'});
        this._more = new St.Label({style_class: 'sp-soft'});
        const text = new St.BoxLayout({vertical: true, y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        text.add_child(this._title);
        text.add_child(this._more);
        const row = new St.BoxLayout({style_class: 'sp-widget-row', y_align: Clutter.ActorAlign.CENTER, y_expand: true});
        row.add_child(this._icon);
        row.add_child(text);
        this.actor.add_child(row);
        this._title.text = 'Looking for the battery…';
        this._cancel = new Gio.Cancellable();
        Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
            'org.freedesktop.UPower', PATH, IFACE, this._cancel, (_o, res) => {
                try {
                    this._proxy = Gio.DBusProxy.new_for_bus_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) {
                        console.warn(`Spaces: no battery information: ${e.message}`);
                        this._title.text = 'No battery information';
                    }
                    return;
                }
                this._proxy.connectObject('g-properties-changed', () => this._sync(), this);
                this._sync();
            });
    }

    start() {
        this._sync();
    }

    _sync() {
        if (!this._proxy)
            return;
        const b = readBattery(this._proxy);
        this._icon.icon_name = b.present ? b.icon : 'battery-missing-symbolic';
        this._title.text = b.present ? `${b.percentage} %` : 'No battery';
        this._more.text = !b.present ? 'This computer has none' : this.compact || !b.subtitle ? b.title : `${b.title}\n${b.subtitle}`;
        this.actor.accessible_name = `Battery, ${this._title.text}, ${this._more.text}`;
    }

    destroy() {
        this._cancel.cancel();
        this._proxy?.disconnectObject(this);
        this._proxy = null;
        super.destroy();
    }
}
