// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {shortcutRow} from './shortcut.js';

const LENGTHS = [['manual', 'Until I turn it off'], ['25min', '25 minutes'], ['1h', '1 hour'], ['morning', 'Until tomorrow morning']];

export function fill(page, settings, window) {
    const group = (title, description) => {
        const g = new Adw.PreferencesGroup({title, description});
        page.add(g);
        return g;
    };
    const toggle = (g, key, title, subtitle) => {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        g.add(row);
    };

    const quick = group('Quick settings', 'Wi-Fi, Bluetooth, brightness and volume stay as GNOME has them');
    toggle(quick, 'focus', 'Focus', 'A button that turns on Do Not Disturb for a while, and puts it back as it was');
    toggle(quick, 'battery', 'Battery details', 'Time left, power use and battery health, where the computer reports them');
    toggle(quick, 'media', 'Media players', 'Previous, play or pause and next for every player that is running');

    const focus = group('Focus', 'What the Focus button does');
    const length = new Adw.ComboRow({
        title: 'Length', subtitle: 'Used when you press the button',
        model: Gtk.StringList.new(LENGTHS.map(([, label]) => label)),
    });
    const show = () => (length.selected = Math.max(0, LENGTHS.findIndex(([key]) => key === settings.get_string('focus-length'))));
    show();
    length.connect('notify::selected', () => settings.set_string('focus-length', LENGTHS[length.selected][0]));
    const changed = settings.connect('changed::focus-length', show);
    page.connect('destroy', () => settings.disconnect(changed));
    focus.add(length);
    toggle(focus, 'focus-dim', 'Dim other windows', 'Windows of apps you are not using get darker while Focus is on');

    const sound = group('Sound and display', 'Volume, brightness, keyboard light and microphone');
    toggle(sound, 'osd', 'On-screen display', 'One compact bar at the bottom of each screen, in the look of Spaces');
    toggle(sound, 'devices', 'Next sound device', 'Middle-click the volume icon in the panel for the next output, or use a shortcut');
    sound.add(shortcutRow(window, settings, 'next-output', 'Next output'));
    sound.add(shortcutRow(window, settings, 'next-input', 'Next input'));

    const messages = group('Notifications', 'In the list under the clock');
    toggle(messages, 'grouping', 'Group by app', 'Several from one app are shown as one, with the newest on top. Urgent ones stay apart');
    toggle(messages, 'history', 'Remember dismissed', 'Keeps the last 50 you dismissed, in memory only. They are gone when Spaces stops or the screen locks');
}
