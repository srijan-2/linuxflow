// SPDX-License-Identifier: GPL-2.0-or-later
// Usage: gjs -m restore.js <compiled-schema-dir>   (used by uninstall.sh; works without the Shell)
import Gio from 'gi://Gio';
import {giveBack as giveBackBanners} from './modules/control/quiet.js';
import {giveBack as giveBackDock} from './modules/dock/rivals.js';
import {giveBack as giveBackMonitors} from './modules/monitors/setting.js';
import {giveBack as giveBackTiling} from './modules/tiling/taken.js';
import {restore} from './ownership.js';

const source = Gio.SettingsSchemaSource.new_from_directory(
    ARGV[0], Gio.SettingsSchemaSource.get_default(), false);
const settings = (name = '') => new Gio.Settings({
    settings_schema: source.lookup(`org.gnome.shell.extensions.spaces${name}`, false),
});
restore(settings());
if (Gio.SettingsSchemaSource.get_default().lookup('org.gnome.shell', true))
    giveBackDock(settings('.dock'));
giveBackBanners(settings('.control'));
giveBackTiling(settings('.tiling'));
giveBackMonitors(settings('.monitors'));
