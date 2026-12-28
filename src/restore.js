// SPDX-License-Identifier: GPL-2.0-or-later
// Usage: gjs -m restore.js <compiled-schema-dir>   (used by uninstall.sh; works without the Shell)
import Gio from 'gi://Gio';
import {restore} from './ownership.js';

const source = Gio.SettingsSchemaSource.new_from_directory(
    ARGV[0], Gio.SettingsSchemaSource.get_default(), false);
restore(new Gio.Settings({
    settings_schema: source.lookup('org.gnome.shell.extensions.spaces', false),
}));
