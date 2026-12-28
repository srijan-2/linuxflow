// SPDX-License-Identifier: GPL-2.0-or-later
// Do Not Disturb, taken by Focus and given back as it was. Gio only, so the uninstaller can use it without the Shell.
import Gio from 'gi://Gio';

export const bannerSettings = () => new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});

export function take(settings, banners) {
    settings.set_string('focus-saved', banners.get_boolean('show-banners') ? 'banners-on' : 'banners-off');
    Gio.Settings.sync(); // on disk before anything changes
    banners.set_boolean('show-banners', false);
}

export function giveBack(settings, banners = bannerSettings()) {
    const saved = settings.get_string('focus-saved');
    if (!saved)
        return;
    banners.set_boolean('show-banners', saved !== 'banners-off');
    settings.reset('focus-saved');
}
