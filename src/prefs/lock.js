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
    const glass = new Adw.SwitchRow({title: 'Glass', subtitle: 'Digits and player card bend and light the picture'});
    settings.bind('glass', glass, 'active', Gio.SettingsBindFlags.DEFAULT);
    clock.add(glass);
    const style = new Adw.ComboRow({title: 'Style', model: Gtk.StringList.new(Object.values(STYLES))});
    style.selected = Object.keys(STYLES).indexOf(settings.get_string('clock-style'));
    style.connect('notify::selected', () => settings.set_string('clock-style', Object.keys(STYLES)[style.selected]));
    clock.add(style);
    const choice = (group, key, title, names, subtitle = '') => {
        const row = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(Object.values(names))});
        row.selected = Object.keys(names).indexOf(settings.get_string(key));
        row.connect('notify::selected', () => settings.set_string(key, Object.keys(names)[row.selected]));
        group.add(row);
        return row;
    };
    const percent = (group, key, title, lower, upper, subtitle = 'Percent') => {
        const row = new Adw.SpinRow({
            title, subtitle, adjustment: new Gtk.Adjustment({lower, upper, step_increment: 5}),
            value: settings.get_double(key) * 100,
        });
        row.connect('notify::value', () => settings.set_double(key, row.value / 100));
        group.add(row);
    };
    choice(clock, 'clock-weight', 'Weight', {
        style: 'The style’s own', Light: 'Light', Medium: 'Medium', 'Semi-Bold': 'Semi-bold', Bold: 'Bold', 'Ultra-Bold': 'Heavy',
    });
    choice(clock, 'clock-align', 'Side', {left: 'Left', center: 'Middle', right: 'Right'});
    percent(clock, 'clock-position', 'Distance from the top', 0, 35, 'Percent of the screen; 0 leaves it to the style');
    percent(clock, 'clock-opacity', 'Opacity of glass digits', 25, 100, 'Percent; more where they could not be read');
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

    const picture = new Adw.PreferencesGroup({title: 'Wallpaper and notes'});
    page.add(picture);
    choice(picture, 'wallpaper-motion', 'Motion', {off: 'Still', pointer: 'Follows the pointer', cinematic: 'Follows and drifts'},
        'Depth needs the Depth module and its model. Still when animations are off.');
    for (const [name, title, subtitle] of [['battery', 'Battery', ''], ['devices', 'Device batteries', 'Mouse, keyboard, headphones'],
        ['weather', 'Weather', 'The last one GNOME fetched; no place name']]) {
        const row = new Adw.SwitchRow({title, subtitle, active: settings.get_strv('widgets').includes(name)});
        row.connect('notify::active', () => {
            const others = settings.get_strv('widgets').filter(n => n !== name);
            settings.set_strv('widgets', row.active ? [...others, name] : others);
        });
        picture.add(row);
    }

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
    for (const [key, name, subtitle] of [['media-art', 'Cover', 'Press it on the lock screen for the large view'],
        ['media-art-online', 'Fetch covers from the web', 'For players that only name an https address, such as Spotify']]) {
        const row = new Adw.SwitchRow({title: name, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        settings.bind('show-media-title', row, 'sensitive', Gio.SettingsBindFlags.GET);
        media.add(row);
    }
}
