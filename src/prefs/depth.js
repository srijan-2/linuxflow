// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {displayName} from '../model.js';
import {modelInstalled} from '../modules/depth/paths.js';

const PHASES = {dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night'};
const MODES = {off: 'Always the same', grade: 'Same picture, changing light', pictures: 'A picture for each time'};
const PREVIEW = [112, 63];

Gio._promisify(Gtk.FileDialog.prototype, 'open', 'open_finish');
Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');
Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_at_scale_async', 'new_from_stream_finish');

export const DepthPage = {
    title: 'Depth',
    subtitle: 'Moving wallpapers, light over the day, a wallpaper per workspace',
    fill(page, settings, window, main) {
        page.add(movement(settings, window));
        page.add(daylight(settings, window));
        page.add(perWorkspace(settings, window, main));
    },
};

function movement(settings, window) {
    const group = new Adw.PreferencesGroup({title: 'Movement'});
    group.add(modelRow(window));
    toggle(group, settings, 'follow-pointer', 'Follow the pointer', 'Near things move a little against far ones');
    toggle(group, settings, 'drift', 'Slow camera', 'The view drifts and breathes by itself');
    const amount = new Adw.SpinRow({
        title: 'Strength', subtitle: 'Pixels between the nearest and the farthest point',
        adjustment: new Gtk.Adjustment({lower: 4, upper: 24, step_increment: 1}),
    });
    settings.bind('amplitude', amount, 'value', Gio.SettingsBindFlags.DEFAULT);
    group.add(amount);
    toggle(group, settings, 'pause-on-battery', 'Stand still on battery', '');
    return group;
}

function modelRow(window) {
    const row = new Adw.ActionRow({title: 'Depth model', subtitle_selectable: true, use_markup: false});
    if (modelInstalled()) {
        row.subtitle = 'Installed. Each new wallpaper is looked at once, on this computer.';
        return row;
    }
    const script = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent()
        .resolve_relative_path('modules/depth/helper/setup.sh').get_path();
    const command = `sh ${GLib.shell_quote(script)}`;
    row.subtitle = 'Not installed, so pictures stay flat. Everything else works. To install it (65 MB), run this in a terminal:\n' +
        command;
    const copy = new Gtk.Button({
        icon_name: 'edit-copy-symbolic', tooltip_text: 'Copy the command', valign: Gtk.Align.CENTER, css_classes: ['flat'],
    });
    copy.connect('clicked', () => {
        copy.get_clipboard().set(command);
        window.add_toast(new Adw.Toast({title: 'Command copied', timeout: 2}));
    });
    row.add_suffix(copy);
    return row;
}

function daylight(settings, window) {
    const group = new Adw.PreferencesGroup({title: 'Light over the day'});
    const mode = new Adw.ComboRow({title: 'Wallpaper', model: Gtk.StringList.new(Object.values(MODES))});
    group.add(mode);
    const hours = [['morning', 'Dawn', 4, 10], ['evening', 'Dusk', 15, 22]].map(([key, title, lower, upper]) => {
        const row = new Adw.SpinRow({
            title, subtitle: 'O’clock', digits: 1, adjustment: new Gtk.Adjustment({lower, upper, step_increment: 0.5}),
        });
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
        return row;
    });
    const pictures = Object.entries(PHASES).map(([phase, title]) => {
        const row = pictureRow(settings, 'light-pictures', phase, title, 'Not set', window);
        group.add(row);
        return row;
    });
    const show = () => {
        const value = settings.get_string('light');
        mode.selected = Object.keys(MODES).indexOf(value);
        hours.forEach(row => (row.visible = value !== 'off'));
        pictures.forEach(row => (row.visible = value === 'pictures'));
    };
    mode.connect('notify::selected', () => settings.set_string('light', Object.keys(MODES)[mode.selected]));
    follow(mode, settings, 'light', show);
    return group;
}

function perWorkspace(settings, window, main) {
    const group = new Adw.PreferencesGroup({title: 'Wallpaper per workspace'});
    const entries = main.get_value('workspaces').deepUnpack();
    if (!entries.length || !main.get_boolean('manage-workspaces')) {
        group.description = 'This needs “Keep empty workspaces”, so that a workspace stays the same one.';
        return group;
    }
    group.description = 'Your GNOME wallpaper setting is never changed';
    entries.forEach(([id, name], i) =>
        group.add(pictureRow(settings, 'wallpapers', id, displayName(name, i), 'GNOME’s wallpaper', window)));
    return group;
}

// One picture of a dictionary setting, with a preview, a button to choose and one to clear.
function pictureRow(settings, key, name, title, unset, window) {
    const row = new Adw.ActionRow({title, activatable: true, use_markup: false});
    const preview = new Gtk.Picture({
        content_fit: Gtk.ContentFit.COVER, width_request: PREVIEW[0], height_request: PREVIEW[1],
        margin_top: 8, margin_bottom: 8, overflow: Gtk.Overflow.HIDDEN, css_classes: ['card'],
    });
    row.add_prefix(preview);
    const clear = new Gtk.Button({
        icon_name: 'edit-clear-symbolic', tooltip_text: `Clear ${title}`, valign: Gtk.Align.CENTER, css_classes: ['flat'],
    });
    row.add_suffix(clear);
    row.add_suffix(new Gtk.Image({icon_name: 'document-open-symbolic'}));

    const get = () => settings.get_value(key).deepUnpack();
    const set = uri => {
        const {[name]: _, ...rest} = get();
        settings.set_value(key, new GLib.Variant('a{ss}', uri ? {...rest, [name]: uri} : rest));
    };
    let shown;
    const show = async () => {
        const uri = get()[name];
        clear.visible = !!uri;
        if (uri === shown && uri)
            return;
        shown = uri;
        preview.paintable = null;
        preview.alternative_text = row.subtitle = uri ? Gio.File.new_for_uri(uri).get_basename() : unset;
        if (!uri)
            return;
        try {
            const stream = await Gio.File.new_for_uri(uri).read_async(0, null);
            const pixbuf = await GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream, PREVIEW[0] * 2, PREVIEW[1] * 2 * 2, true, null);
            if (shown === uri)
                preview.paintable = Gdk.Texture.new_for_pixbuf(pixbuf);
        } catch {
            row.subtitle = `${row.subtitle} cannot be opened. ${unset === 'Not set' ? 'The one before it' : unset} is shown instead.`;
        }
    };
    clear.connect('clicked', () => set(null));
    row.connect('activated', async () => {
        const filter = new Gtk.FileFilter({name: 'Pictures'});
        filter.add_pixbuf_formats();
        const dialog = new Gtk.FileDialog({title: `Wallpaper: ${title}`, default_filter: filter});
        const current = get()[name];
        if (current)
            dialog.initial_file = Gio.File.new_for_uri(current);
        else
            dialog.initial_folder = Gio.File.new_for_path('/usr/share/backgrounds');
        try {
            set((await dialog.open(window, null)).get_uri());
        } catch {
            // closed without a choice
        }
    });
    follow(row, settings, key, show);
    return row;
}

function toggle(group, settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
}

// shows a setting now and whenever it changes, until the page is closed
function follow(widget, settings, key, show) {
    const id = settings.connect(`changed::${key}`, show);
    widget.connect('destroy', () => settings.disconnect(id));
    show();
}
