// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {names, switchOff} from '../modules/dock/rivals.js';

export function fill(page, settings) {
    const other = new Adw.PreferencesGroup();
    page.add(other);
    const row = new Adw.ActionRow();
    const button = new Gtk.Button({label: 'Switch it off', valign: Gtk.Align.CENTER, css_classes: ['suggested-action']});
    button.connect('clicked', () => switchOff(settings, settings.get_strv('waiting-for')));
    row.add_prefix(new Gtk.Image({icon_name: 'dialog-information-symbolic'}));
    row.add_suffix(button);
    other.add(row);
    const show = () => {
        const waiting = settings.get_strv('waiting-for');
        other.visible = waiting.length > 0;
        row.title = `Waiting for ${names(waiting)}`;
        row.subtitle = 'Only one dock can be there at a time. It comes back when you turn Spaces Dock off';
    };
    show();
    const id = settings.connect('changed::waiting-for', show);
    page.connect('destroy', () => settings.disconnect(id));

    const choice = (group, key, title, subtitle, options) => {
        const ids = Object.keys(options);
        const combo = new Adw.ComboRow({title, subtitle, model: Gtk.StringList.new(Object.values(options))});
        combo.selected = ids.indexOf(settings.get_string(key));
        combo.connect('notify::selected', () => settings.set_string(key, ids[combo.selected]));
        group.add(combo);
    };
    const slider = (group, key, title, subtitle, adjustment, options = {}) => {
        const line = new Adw.ActionRow({title, subtitle});
        const scale = new Gtk.Scale({
            adjustment: new Gtk.Adjustment(adjustment), width_request: 220, valign: Gtk.Align.CENTER, hexpand: false,
            draw_value: true, value_pos: Gtk.PositionType.LEFT, ...options,
        });
        settings.bind(key, scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        line.add_suffix(scale);
        line.activatable_widget = scale;
        group.add(line);
        return scale;
    };
    const toggle = (group, key, title, subtitle) => {
        const line = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, line, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(line);
    };

    const look = new Adw.PreferencesGroup({title: 'Place and size', description: 'The dock is on your primary screen'});
    page.add(look);
    choice(look, 'position', 'Edge', '', {bottom: 'Bottom', left: 'Left', right: 'Right'});
    choice(look, 'visibility', 'When it is there', 'Push the pointer against the edge, or press Ctrl+Alt+Tab',
        {always: 'Always', windows: 'If there is room', hide: 'When asked for'});
    slider(look, 'icon-size', 'Icon size', 'Icons shrink by themselves when there are many',
        {lower: 24, upper: 80, step_increment: 4, page_increment: 8}, {digits: 0});
    slider(look, 'magnification', 'Magnification', 'How much icons grow under the pointer',
        {lower: 1, upper: 2, step_increment: 0.1, page_increment: 0.2}, {digits: 1})
        .set_format_value_func((_, value) => value < 1.05 ? 'Off' : `${Math.round(value * 100)} %`);

    const use = new Adw.PreferencesGroup({
        title: 'Windows', description: 'A click never takes you to another workspace. Middle click or Ctrl+click opens a new window',
    });
    page.add(use);
    toggle(use, 'this-workspace', 'Only this workspace', 'Marks and previews leave out windows on other workspaces');
    toggle(use, 'previews', 'Previews', 'Live pictures of an app’s windows when the pointer rests on its icon');
    toggle(use, 'minimize-active', 'Click to minimise', 'Clicking the active app minimises its window if it has only one here');
}
