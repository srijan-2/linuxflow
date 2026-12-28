// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {shortcutRow} from './shortcut.js';

const RIVALS = ['tiling-assistant@leleat-on-github', 'tiling-assistant@ubuntu.com'];
const ACTIVE = 1; // ExtensionState

// unset by default: the suggestions are free in GNOME and Ubuntu as installed
const TILES = [
    ['tile-top', 'Top half', 'Suggestion: Ctrl+Super+T'],
    ['tile-bottom', 'Bottom half', 'Suggestion: Ctrl+Super+B'],
    ['tile-top-left', 'Top left quarter', 'Suggestion: Ctrl+Super+U'],
    ['tile-top-right', 'Top right quarter', 'Suggestion: Ctrl+Super+I'],
    ['tile-bottom-left', 'Bottom left quarter', 'Suggestion: Ctrl+Super+J'],
    ['tile-bottom-right', 'Bottom right quarter', 'Suggestion: Ctrl+Super+K'],
    ['center-window', 'Middle of the screen', 'At its own size. Suggestion: Ctrl+Super+C'],
];

export const tiling = {
    title: 'Tiling',
    subtitle: 'Windows side by side, window groups, a switcher for this workspace',
    fill(page, settings, window) {
        const other = otherTiler(settings);
        page.add(other.group);

        const tiles = new Adw.PreferencesGroup({title: 'Side by side'});
        page.add(tiles);
        tiles.add(switchRow(settings, 'edge-targets', 'Drag to an edge or corner',
            'Sides give halves, corners quarters, the top the whole screen. GNOME’s own “Active Screen Edges” rests meanwhile'));
        tiles.add(switchRow(settings, 'side-by-side', 'Offer other windows for the free space',
            'After tiling one window, pick the next. Esc leaves the space empty'));
        const gap = new Adw.SpinRow({
            title: 'Gap', subtitle: 'Space around tiled windows. From 4 pixels on, the gap can be dragged to resize both sides',
            adjustment: new Gtk.Adjustment({lower: 0, upper: 24, step_increment: 1, page_increment: 4}),
        });
        settings.bind('gap', gap, 'value', Gio.SettingsBindFlags.DEFAULT);
        tiles.add(gap);

        const keys = new Adw.PreferencesGroup({
            title: 'Tile with the keyboard',
            description: 'Left half, right half, maximise and restore keep GNOME’s own shortcuts, normally Super and an arrow key. ' +
                'The same shortcut again puts the window back',
        });
        page.add(keys);
        for (const [key, title, subtitle] of TILES)
            keys.add(shortcutRow(window, settings, key, title, subtitle));

        other.watch(taken => [tiles, keys].forEach(group => (group.sensitive = !taken)));

        const groups = new Adw.PreferencesGroup({
            title: 'Window groups',
            description: 'Windows tiled side by side are a group until one is dragged away. Any others can be grouped by shortcut',
        });
        page.add(groups);
        groups.add(switchRow(settings, 'groups', 'Groups act as one', 'They come to the front and are minimised together'));
        groups.add(shortcutRow(window, settings, 'group-window', 'Group with the window used before',
            'In a group: leave it. Suggestion: Ctrl+Super+G'));
        groups.add(shortcutRow(window, settings, 'switch-here', 'Switch windows here',
            'Within the group, or else on this workspace. Shift goes back. Suggestion: Ctrl+Super+Tab'));
    },
};

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

// Says when Tiling Assistant does the tiling, and lets the user decide. The Shell side does the switching.
function otherTiler(settings) {
    const group = new Adw.PreferencesGroup({visible: false});
    const row = switchRow(settings, 'replace-tiling-assistant', 'Let Spaces do the tiling',
        'Turns Tiling Assistant off. Turning this off again brings it back');
    group.add(row);
    const running = new Set();
    const listeners = [];
    const show = () => {
        const taken = running.size > 0;
        const replaced = settings.get_boolean('replace-tiling-assistant');
        group.visible = taken || replaced;
        group.title = taken ? 'Tiling Assistant is on' : 'Tiling Assistant is paused';
        group.description = taken
            ? 'It tiles windows already, so tiling by Spaces stays off. Window groups and the switcher work'
            : 'Spaces tiles windows instead';
        listeners.forEach(listener => listener(taken));
    };
    const note = (uuid, state) => {
        running[state === ACTIVE ? 'add' : 'delete'](uuid);
        show();
    };

    const cancellable = new Gio.Cancellable();
    const bus = Gio.DBus.session;
    const [name, path, iface] = ['org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions'];
    for (const uuid of RIVALS) {
        bus.call(name, path, iface, 'GetExtensionInfo', new GLib.Variant('(s)', [uuid]), null, Gio.DBusCallFlags.NONE, -1,
            cancellable, (_, result) => {
                try {
                    note(uuid, bus.call_finish(result).recursiveUnpack()[0].state);
                } catch (e) {
                    if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.warn(`Spaces: cannot ask about ${uuid}: ${e.message}`);
                }
            });
    }
    const id = bus.signal_subscribe(name, iface, 'ExtensionStateChanged', path, null, Gio.DBusSignalFlags.NONE,
        (...args) => {
            const [uuid, info] = args[5].recursiveUnpack();
            if (RIVALS.includes(uuid))
                note(uuid, info.state);
        });
    const changed = settings.connect('changed::replace-tiling-assistant', show);
    group.connect('destroy', () => {
        cancellable.cancel();
        bus.signal_unsubscribe(id);
        settings.disconnect(changed);
    });
    return {group, watch(listener) {
        listeners.push(listener);
        show();
    }};
}
