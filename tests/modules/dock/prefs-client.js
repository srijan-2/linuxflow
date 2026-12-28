// SPDX-License-Identifier: GPL-2.0-or-later
// The dock's page of the preferences alone in a window, always at the same place, whatever other modules there are.
// usage: gjs -m prefs-client.js <extension directory>
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import System from 'system';

const [dir] = System.programArgs;
const {fill} = await import(`file://${dir}/prefs/dock.js`);
const source = Gio.SettingsSchemaSource.new_from_directory(`${dir}/schemas`, Gio.SettingsSchemaSource.get_default(), false);
const settings = new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.spaces.dock', false)});
Adw.init();
const loop = new GLib.MainLoop(null, false);
const page = new Adw.PreferencesPage({title: 'Dock'});
const window = new Adw.PreferencesWindow({title: 'page Dock', default_width: 640, default_height: 760});
window.connect('close-request', () => (loop.quit(), false));
fill(page, settings);
window.add(page);
window.title = 'page Dock';
window.present();
await loop.runAsync();
