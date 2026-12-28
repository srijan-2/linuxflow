// SPDX-License-Identifier: GPL-2.0-or-later
// Other docks: switching them off for ours, and undoing exactly that.
// Gio only, so preferences and the uninstaller can use it without the Shell. A running Shell follows the settings.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const RIVALS = {
    'ubuntu-dock@ubuntu.com': 'Ubuntu Dock',
    'dash-to-dock@micxgx.gmail.com': 'Dash to Dock',
    'dash-to-panel@jderose9.github.com': 'Dash to Panel',
};

const ON = 'enabled-extensions', OFF = 'disabled-extensions';
const shell = () => new Gio.Settings({schema_id: 'org.gnome.shell'});

export const switchedOff = settings => settings.get_value('switched-off').deepUnpack();

export function switchOff(settings, ids) {
    const gnome = shell();
    const [on, off] = [gnome.get_strv(ON), gnome.get_strv(OFF)];
    const record = {...switchedOff(settings)};
    ids.forEach(id => (record[id] = on.includes(id)));
    settings.set_value('switched-off', new GLib.Variant('a{sb}', record));
    Gio.Settings.sync(); // the record must be on disk before anything changes
    gnome.set_strv(OFF, [...off, ...ids.filter(id => !off.includes(id))]);
    gnome.set_strv(ON, on.filter(id => !ids.includes(id)));
    Gio.Settings.sync();
}

export function giveBack(settings) {
    const record = switchedOff(settings);
    if (!Object.keys(record).length)
        return;
    const gnome = shell();
    const [on, off] = [gnome.get_strv(ON), gnome.get_strv(OFF)];
    const ids = Object.keys(record).filter(id => id in RIVALS && off.includes(id)); // else it is on again already
    gnome.set_strv(OFF, off.filter(id => !ids.includes(id)));
    gnome.set_strv(ON, [...on, ...ids.filter(id => record[id] && !on.includes(id))]);
    settings.reset('switched-off');
    Gio.Settings.sync();
}

// 'Ubuntu Dock and Dash to Panel'
export const names = ids => ids.map(id => RIVALS[id]).join(' and ');
