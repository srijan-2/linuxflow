// SPDX-License-Identifier: GPL-2.0-or-later
// Small notes under the date, the ones the user chose. They only read what the computer already knows: batteries from
// UPower, and the weather GNOME last fetched itself. Nothing here uses the network, and no place name is shown.
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const UPOWER = 'org.freedesktop.UPower';
const BATTERY = 2; // UPower's device types
const ICONS = {5: 'input-mouse-symbolic', 6: 'input-keyboard-symbolic', 17: 'audio-headset-symbolic', 19: 'audio-headphones-symbolic'};

Gio._promisify(Gio.DBusProxy, 'new', 'new_finish');
Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');

// Tests put a stand-in here
export const source = {weather: () => Main.panel.statusArea.dateMenu?._weatherItem?._weatherClient};

async function device(path, cancellable) {
    const proxy = await Gio.DBusProxy.new(Gio.DBus.system, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, UPOWER, path,
        `${UPOWER}.Device`, cancellable);
    const get = name => proxy.get_cached_property(name)?.unpack();
    return {type: get('Type'), present: get('IsPresent'), percent: get('Percentage')};
}

// [{icon, text}] for the chosen ones, in this order: weather, battery, devices
export async function status(chosen, cancellable) {
    const found = [];
    const weather = chosen.includes('weather') && source.weather();
    if (weather?.available && weather.hasLocation && weather.info?.is_valid())
        found.push({icon: weather.info.get_symbolic_icon_name(), text: weather.info.get_temp_summary()});
    const note = ({percent}, icon) => found.push({icon, text: `${Math.round(percent)} %`});
    try {
        if (chosen.includes('battery')) {
            const own = await device('/org/freedesktop/UPower/devices/DisplayDevice', cancellable);
            if (own.type === BATTERY && own.present)
                note(own, `battery-level-${Math.round(own.percent / 10) * 10}-symbolic`);
        }
        if (chosen.includes('devices')) {
            const reply = await Gio.DBus.system.call(UPOWER, '/org/freedesktop/UPower', UPOWER, 'EnumerateDevices', null, null,
                Gio.DBusCallFlags.NONE, 1000, cancellable);
            for (const path of reply.recursiveUnpack()[0].slice(0, 8)) {
                const other = await device(path, cancellable);
                if (ICONS[other.type] && other.percent > 0 && found.length < 4)
                    note(other, ICONS[other.type]);
            }
        }
    } catch {
        cancellable.set_error_if_cancelled(); // no UPower: no batteries
    }
    return found;
}

// A row of them in the ink of the clock
export function statusRow(notes, pixels, [r, g, b]) {
    const size = Math.round(pixels / St.ThemeContext.get_for_stage(global.stage).scale_factor); // St scales it again
    const row = new St.BoxLayout({style: `spacing: ${size}px; color: rgb(${r}, ${g}, ${b});`});
    for (const {icon, text} of notes) {
        const chip = new St.BoxLayout({style: `spacing: ${Math.round(size / 3)}px;`});
        chip.add_child(new St.Icon({icon_name: icon, icon_size: size}));
        chip.add_child(new St.Label({text, style: `font-size: ${size}px; font-weight: 500;`}));
        row.add_child(chip);
    }
    return row;
}
