// Leaves GNOME settings the way an enabled Spaces would. Usage: gjs -m enabled-state.js <installed-dir>
import Gio from 'gi://Gio';

const [dir] = ARGV;
const {takeOver} = await import(`file://${dir}/ownership.js`);
const monitors = await import(`file://${dir}/modules/monitors/setting.js`);
const source = Gio.SettingsSchemaSource.new_from_directory(`${dir}/schemas`, Gio.SettingsSchemaSource.get_default(), false);
takeOver(new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.spaces', false)}), 7);
monitors.takeOver(new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.spaces.monitors', false)}));
