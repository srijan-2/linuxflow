// SPDX-License-Identifier: GPL-2.0-or-later
// GNOME's own edge tiling is off while Spaces shows its targets, or both would tile on one drag. What the user had is
// noted first, in our settings, so it also comes back after a crash. Gio only.
import Gio from 'gi://Gio';

const KEY = 'edge-tiling', NOTE = 'edge-tiling-before';
const mutter = () => new Gio.Settings({schema_id: 'org.gnome.mutter'});

export function takeEdgeTiling(own) {
    const settings = mutter();
    // already ours, unless somebody has turned it on since
    if (own.get_string(NOTE) && !settings.get_boolean(KEY))
        return;
    own.set_string(NOTE, `${settings.get_user_value(KEY)?.unpack() ?? null}`); // null: never set
    Gio.Settings.sync(); // on disk before anything changes
    settings.set_boolean(KEY, false);
}

export function giveBack(own) {
    const before = own.get_string(NOTE);
    if (before === 'null')
        mutter().reset(KEY);
    else if (before === 'true' || before === 'false')
        mutter().set_boolean(KEY, before === 'true');
    own.reset(NOTE);
    Gio.Settings.sync();
}
