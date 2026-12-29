// SPDX-License-Identifier: GPL-2.0-or-later
// The page of the lock screen extension. That one is an extension of its own, installed next to this one, and turned on
// and off by GNOME over D-Bus. Its own preferences show the same page.
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

const LOCK = 'spaces-lock@antimatter-labs';
const OTHER_CLOCK = 'CustomizeClockOnLockScreen@pratap.fastmail.fm';
const SHELL = ['org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions'];
const STYLES = {light: 'Light', bold: 'Bold', stacked: 'Hours over minutes', gnome: 'GNOME’s own'};

Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');

const shell = async (method, uuid) => {
    const reply = await Gio.DBus.session.call(...SHELL, method, new GLib.Variant('(s)', [uuid]), null,
        Gio.DBusCallFlags.NONE, -1, null);
    return reply.recursiveUnpack()[0];
};

// Settings of the lock screen extension in this directory, or null if it is not installed there
function settingsIn(directory) {
    const schemas = directory.get_child('schemas');
    if (!schemas.get_child('gschemas.compiled').query_exists(null))
        return null;
    const source = Gio.SettingsSchemaSource.new_from_directory(schemas.get_path(), Gio.SettingsSchemaSource.get_default(), false);
    return new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.spaces-lock', false)});
}

// The row on the page "Modules". extensions: the directory this extension is in; open(title, page) shows a page.
export function lockGroup(extensions, open) {
    const group = new Adw.PreferencesGroup();
    const row = new Adw.SwitchRow({title: 'Lock screen', subtitle: 'Your wallpaper stays, with a large clock in it', sensitive: false});
    group.add(row);
    const settings = settingsIn(extensions.get_child(LOCK));
    if (!settings) {
        row.subtitle = 'Not installed: it is an extension of its own, Spaces Lock';
        return group;
    }
    const button = new Gtk.Button({
        icon_name: 'emblem-system-symbolic', tooltip_text: 'Lock screen settings', valign: Gtk.Align.CENTER, css_classes: ['flat'],
    });
    button.connect('clicked', () => {
        const page = new Adw.PreferencesPage();
        fillLock(page, settings);
        open('Lock screen', page);
    });
    row.add_suffix(button);

    let shown; // what GNOME says; the switch follows it
    const show = info => {
        row.sensitive = 'enabled' in info;
        if (!row.sensitive)
            row.subtitle = 'Installed. Log out and in again to use it.';
        shown = !!info.enabled;
        row.active = shown;
    };
    const ask = () => shell('GetExtensionInfo', LOCK).then(show).catch(() => (row.subtitle = 'GNOME Shell does not answer'));
    row.connect('notify::active', () => {
        if (row.active !== shown)
            shell(row.active ? 'EnableExtension' : 'DisableExtension', LOCK).then(ask, ask);
    });
    const [name, path, iface] = SHELL;
    const watch = Gio.DBus.session.signal_subscribe(name, iface, 'ExtensionStateChanged', path, LOCK, Gio.DBusSignalFlags.NONE, ask);
    row.connect('destroy', () => Gio.DBus.session.signal_unsubscribe(watch));
    ask();
    return group;
}

export function fillLock(page, settings) {
    const clock = new Adw.PreferencesGroup({title: 'Clock'});
    page.add(clock);
    const style = new Adw.ComboRow({title: 'Style', model: Gtk.StringList.new(Object.values(STYLES))});
    style.selected = Object.keys(STYLES).indexOf(settings.get_string('clock-style'));
    style.connect('notify::selected', () => settings.set_string('clock-style', Object.keys(STYLES)[style.selected]));
    clock.add(style);
    const size = new Adw.SpinRow({
        title: 'Size', subtitle: 'Percent', adjustment: new Gtk.Adjustment({lower: 70, upper: 130, step_increment: 5}),
        value: settings.get_double('clock-size') * 100,
    });
    size.connect('notify::value', () => settings.set_double('clock-size', size.value / 100));
    clock.add(size);
    clock.add(new Adw.ActionRow({
        title: 'Behind the picture',
        subtitle: 'With the Depth module and its model on, the clock stands behind what is in front in your wallpaper',
    }));
    shell('GetExtensionInfo', OTHER_CLOCK).then(({enabled}) => {
        if (enabled) {
            clock.description = '“Customize Clock on Lock Screen” is on, so the clock is left to it and Spaces shows only the wallpaper';
            style.sensitive = size.sensitive = false;
        }
    }).catch(() => {});

    const media = new Adw.PreferencesGroup({title: 'Media'});
    page.add(media);
    const controls = new Adw.SwitchRow({title: 'Controls', subtitle: 'Previous, play and next for the running player'});
    settings.bind('show-media', controls, 'active', Gio.SettingsBindFlags.DEFAULT);
    media.add(controls);
    const title = new Adw.SwitchRow({
        title: 'Title and artist', subtitle: 'Anyone can read them. Hidden too when GNOME hides notifications on the lock screen.',
    });
    settings.bind('show-media-title', title, 'active', Gio.SettingsBindFlags.DEFAULT);
    settings.bind('show-media', title, 'sensitive', Gio.SettingsBindFlags.GET);
    media.add(title);
}
