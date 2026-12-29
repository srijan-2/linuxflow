// SPDX-License-Identifier: GPL-2.0-or-later
// What Tiling takes from GNOME while it runs, and gives back: its own edge tiling, or both would tile on one drag, and
// Tiling Assistant, if the user asked for that. What was before is noted first, in our settings, so it also comes back
// after a crash or an uninstall. Gio only; a running Shell follows the settings.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const RIVALS = ['tiling-assistant@leleat-on-github', 'tiling-assistant@ubuntu.com'];

const KEY = 'edge-tiling', NOTE = 'edge-tiling-before';
const ON = 'enabled-extensions', OFF = 'disabled-extensions', PAUSED = 'paused-extensions';
const mutter = () => new Gio.Settings({schema_id: 'org.gnome.mutter'});
const shell = () => new Gio.Settings({schema_id: 'org.gnome.shell'});

export function takeEdgeTiling(own) {
    const settings = mutter();
    // already ours, unless somebody has turned it on since
    if (own.get_string(NOTE) && !settings.get_boolean(KEY))
        return;
    own.set_string(NOTE, `${settings.get_user_value(KEY)?.unpack() ?? null}`); // null: never set
    Gio.Settings.sync(); // on disk before anything changes
    settings.set_boolean(KEY, false);
}

export function giveEdgeTiling(own) {
    const before = own.get_string(NOTE);
    const settings = mutter();
    if (settings.get_boolean(KEY)) {
        // the user has turned it on meanwhile: that is what they want now
    } else if (before === 'null') {
        settings.reset(KEY);
    } else if (before === 'true' || before === 'false') {
        settings.set_boolean(KEY, before === 'true');
    }
    own.reset(NOTE);
    Gio.Settings.sync();
}

export const paused = own => Object.keys(own.get_value(PAUSED).deepUnpack());

export function pause(own, ids) {
    const gnome = shell();
    const [on, off] = [gnome.get_strv(ON), gnome.get_strv(OFF)];
    // Ubuntu's runs without being in the list of enabled ones, and should not be in it afterwards
    own.set_value(PAUSED, new GLib.Variant('a{sb}', Object.fromEntries(ids.map(id => [id, on.includes(id)]))));
    Gio.Settings.sync();
    gnome.set_strv(OFF, [...off, ...ids.filter(id => !off.includes(id))]);
    gnome.set_strv(ON, on.filter(id => !ids.includes(id)));
}

export function resume(own) {
    const before = own.get_value(PAUSED).deepUnpack();
    const ids = Object.keys(before).filter(id => RIVALS.includes(id));
    if (ids.length) {
        const gnome = shell();
        const [on, off] = [gnome.get_strv(ON), gnome.get_strv(OFF)];
        const ours = ids.filter(id => off.includes(id)); // else it is on again already
        gnome.set_strv(OFF, off.filter(id => !ours.includes(id)));
        gnome.set_strv(ON, [...on, ...ours.filter(id => before[id] && !on.includes(id))]);
    }
    own.reset(PAUSED);
    Gio.Settings.sync();
}

export function giveBack(own) {
    giveEdgeTiling(own);
    resume(own);
}
