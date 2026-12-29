// SPDX-License-Identifier: GPL-2.0-or-later
// Battery (I3): time left or until full, power draw and health, from UPower's own signals. Hidden without a battery.
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {batteryText} from './logic.js';
import {install, uninstall} from './quick.js';

export const PATH = '/org/freedesktop/UPower/devices/DisplayDevice';
export const IFACE = 'org.freedesktop.UPower.Device';

// What a UPower device proxy says as {present, title, subtitle, icon, percentage}; also used by the Widgets module
export function readBattery(proxy) {
    const get = name => proxy.get_cached_property(name)?.deepUnpack();
    if (!get('IsPresent'))
        return {present: false};
    return {
        present: true, icon: get('IconName') || 'battery-symbolic', percentage: Math.round(get('Percentage') ?? 0),
        ...batteryText({
            state: get('State'), timeToEmpty: get('TimeToEmpty'), timeToFull: get('TimeToFull'),
            energyRate: get('EnergyRate'), energyFull: get('EnergyFull'), energyFullDesign: get('EnergyFullDesign'),
        }),
    };
}

const BatteryItem = GObject.registerClass(
class BatteryItem extends QuickToggle {
    constructor() {
        super({title: '', iconName: 'battery-symbolic', toggleMode: false, visible: false});
        this.connect('clicked', () => {
            Main.panel.closeQuickSettings();
            Shell.AppSystem.get_default().lookup_app('gnome-power-panel.desktop')?.activate();
        });
    }
});

export class Battery {
    enable() {
        this._item = new BatteryItem();
        this._indicator = install([this._item]);
        this._cancel = new Gio.Cancellable();
        Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
            'org.freedesktop.UPower', PATH, IFACE, this._cancel, (_o, res) => {
                try {
                    this._proxy = Gio.DBusProxy.new_for_bus_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.warn(`Spaces: no battery information: ${e.message}`);
                    return;
                }
                this._proxy.connectObject('g-properties-changed', () => this._sync(), this);
                this._sync();
            });
    }

    disable() {
        this._cancel?.cancel();
        this._proxy?.disconnectObject(this);
        uninstall(this._indicator);
        this._proxy = this._item = this._indicator = this._cancel = null;
    }

    _sync() {
        const {present, title, subtitle, icon} = readBattery(this._proxy);
        if (!present) {
            this._item.visible = false;
            return;
        }
        this._item.set({title, subtitle, iconName: icon, visible: true});
        this._item.accessible_name = `Battery, ${title}${subtitle ? `, ${subtitle}` : ''}`;
    }
}
