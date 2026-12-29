// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {MAX_PORTS, MAX_UNITS, parsePort, ports, units, validUnit} from '../modules/widgets/logic.js';
import {shortcutRow} from './shortcut.js';

// A list of things the user typed: each can be removed, and a new one is checked before it is kept.
// read() gives the stored list, write(list) stores it, parse(text) returns the value or null.
function listEditor(page, {title, description, hint, max, read, write, parse, show, bad}) {
    const group = new Adw.PreferencesGroup({title, description: description ?? ''});
    page.add(group);
    let rows = [];
    const entry = new Adw.EntryRow({title: hint, show_apply_button: false});
    const add = new Gtk.Button({icon_name: 'list-add-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Add'});
    entry.add_suffix(add);
    group.add(entry);
    const fill = () => {
        rows.forEach(r => group.remove(r));
        const list = read();
        rows = list.map(item => {
            const row = new Adw.ActionRow({title: GLib.markup_escape_text(show(item), -1)});
            const remove = new Gtk.Button({icon_name: 'edit-delete-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'],
                tooltip_text: `Remove ${show(item)}`});
            remove.connect('clicked', () => write(read().filter(i => i !== item)));
            row.add_suffix(remove);
            group.add(row);
            return row;
        });
        entry.sensitive = list.length < max;
        entry.title = list.length < max ? hint : `At most ${max}`;
    };
    const submit = () => {
        const value = parse(entry.text);
        if (value === null || read().includes(value)) {
            entry.add_css_class('error');
            entry.title = bad;
            return;
        }
        entry.remove_css_class('error');
        write([...read(), value]);
        entry.text = '';
    };
    add.connect('clicked', submit);
    entry.connect('entry-activated', submit);
    entry.connect('changed', () => entry.remove_css_class('error'));
    const id = settings => settings.connect('changed', fill);
    fill();
    return {refresh: fill, id};
}

export function fill(page, settings, window, main) {
    const switchRow = (group, key, title, subtitle) => {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
    };

    const desk = new Adw.PreferencesGroup({
        title: 'On the desktop',
        description: 'A few calm widgets below your windows, on the main screen. Turn the module on first. The first time, ' +
            'only the clock and the calendar show. Move, resize, add and remove in edit mode: right-click the desktop, ' +
            'use the shortcut below, or press the button.',
    });
    page.add(desk);
    const edit = new Adw.ActionRow({title: 'Edit the widgets', subtitle: 'Shows a grid on the desktop; Esc or Done ends it'});
    const button = new Gtk.Button({label: 'Edit', valign: Gtk.Align.CENTER, css_classes: ['suggested-action']});
    button.connect('clicked', () => settings.set_boolean('edit-request', true));
    main?.bind('module-widgets', button, 'sensitive', Gio.SettingsBindFlags.GET);
    edit.add_suffix(button);
    desk.add(edit);
    desk.add(shortcutRow(window, settings, 'edit-shortcut', 'Edit shortcut', 'Not set until you choose one'));
    switchRow(desk, 'fade', 'Fade while windows are open', 'Only the opacity changes. Covered or hidden widgets use nothing anyway');

    const weather = new Adw.PreferencesGroup({
        title: 'Weather',
        description: 'Uses the network. GNOME’s own weather service fetches the forecast for the place you chose in GNOME Weather; ' +
            'Spaces never finds out where you are. Without GNOME Weather or a place, the widget says so and does nothing.',
    });
    page.add(weather);
    switchRow(weather, 'weather', 'Allow the Weather widget', 'Off by default. Then add it in edit mode');

    const services = {
        title: 'Service status',
        description: 'Nothing leaves this computer. Units are read from your own user systemd (they are never started or ' +
            'stopped), and ports are only tried on 127.0.0.1, every 15 seconds while the widget is visible.',
    };
    const u = listEditor(page, {
        ...services, hint: 'Add a user unit, like syncthing.service', max: MAX_UNITS,
        read: () => units(settings.get_strv('units')), write: list => settings.set_strv('units', list),
        parse: text => (validUnit(text.trim()) ? text.trim() : null), show: i => i, bad: 'A unit name ends in .service, .socket, .timer, .target or .path',
    });
    const p = listEditor(page, {
        title: 'Local ports', hint: 'Add a port, 1 to 65535', max: MAX_PORTS,
        read: () => ports(settings.get_value('ports').deepUnpack()),
        write: list => settings.set_value('ports', new GLib.Variant('au', list)),
        parse: parsePort, show: i => `127.0.0.1:${i}`, bad: 'A port is a number from 1 to 65535',
    });
    const ids = [u.id(settings), p.id(settings)];
    page.connect('destroy', () => ids.forEach(id => settings.disconnect(id)));
}
