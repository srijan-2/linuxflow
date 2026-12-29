// SPDX-License-Identifier: GPL-2.0-or-later
// GNOME's "workspaces on primary display only", which has to be off while every monitor has its own workspace.
// Gio only and the same rule as ../../ownership.js, so that uninstalling can undo it without the Shell.
import Gio from 'gi://Gio';

const KEY = 'workspaces-only-on-primary';
const mutter = () => new Gio.Settings({schema_id: 'org.gnome.mutter'});

export function takeOver(settings) {
    if (settings.get_string('snapshot'))
        return; // already done; later changes by the user are theirs
    const gnome = mutter();
    settings.set_string('snapshot', `${gnome.get_user_value(KEY)?.unpack() ?? 'unset'}`);
    Gio.Settings.sync(); // on disk before anything changes
    if (gnome.get_boolean(KEY))
        gnome.set_boolean(KEY, false);
    Gio.Settings.sync();
}

export function giveBack(settings) {
    const saved = settings.get_string('snapshot');
    if (!saved)
        return;
    const gnome = mutter();
    if (!gnome.get_boolean(KEY)) { // else the user has turned it on again meanwhile
        if (saved === 'true' || saved === 'false')
            gnome.set_boolean(KEY, saved === 'true');
        else
            gnome.reset(KEY);
    }
    settings.reset('snapshot');
    Gio.Settings.sync();
}
