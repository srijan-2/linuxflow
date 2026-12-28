// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

const STYLES = ['ribbon', 'scale', 'gnome'];

export function fill(page, settings) {
    const pace = new Adw.PreferencesGroup();
    page.add(pace);
    const speed = new Adw.SpinRow({
        title: 'Speed',
        subtitle: 'Of all desktop animations. 1 is normal, 2 is twice as fast',
        digits: 2,
        adjustment: new Gtk.Adjustment({lower: 0.5, upper: 2, step_increment: 0.25, page_increment: 0.5}),
    });
    settings.bind('speed', speed, 'value', Gio.SettingsBindFlags.DEFAULT);
    pace.add(speed);

    const group = new Adw.PreferencesGroup({
        title: 'Animations',
        description: 'What is off looks the way GNOME does it. If animations are turned off in the system settings, nothing moves',
    });
    page.add(group);
    const style = new Adw.ComboRow({
        title: 'Minimise and restore',
        subtitle: 'Windows go to their dock icon, or to the workspace name in the panel',
        model: Gtk.StringList.new(['Ribbon', 'Shrink', 'Leave to GNOME']),
        selected: STYLES.indexOf(settings.get_string('minimise')),
    });
    style.connect('notify::selected', () => settings.set_string('minimise', STYLES[style.selected]));
    group.add(style);
    for (const [key, title, subtitle] of [
        ['windows', 'Windows', 'Open, close, maximise, fullscreen, snap, show desktop'],
        ['workspaces', 'Workspaces', 'Switching workspaces, and the overview'],
        ['popups', 'Menus and notifications', 'Also the quick settings'],
        ['launch', 'App starting', 'A light moves under the workspace name until the window is there'],
    ]) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
    }
}
