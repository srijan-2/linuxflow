// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {displayName} from '../model.js';
import {shortcutRow} from './shortcut.js';

const SWITCHES = [
    ['edge-drag', 'Drag windows across the screen edge',
        'Hold a dragged window at the left or right edge to take it to the next workspace. Let go earlier and it tiles as before'],
    ['workspace-search', 'Find workspaces in the overview', 'Type a name, or “workspace 3”'],
    ['fullscreen-workspaces', 'Fullscreen windows get their own workspace',
        'It sits next to the one the window came from, and goes away when the window leaves fullscreen or closes'],
    ['recent-order', 'Order workspaces by recent use', 'A workspace moves to the front after 5 seconds of use'],
];

// unset by default: the suggestions are free in GNOME and Ubuntu as installed
const SHORTCUTS = [
    ['recent-workspace', 'Previous workspace', 'Again to come back. Suggestion: Super+Backspace'],
    ['app-overview', 'Windows of the current app', 'From all workspaces, to pick one. Suggestion: Super+W'],
    ['assign-app', 'Assign the current app to this workspace', 'Again to undo. Suggestion: Shift+Super+W'],
    ['toggle-sticky', 'Pin the current window to all workspaces', 'Again to undo. Suggestion: Shift+Super+P'],
];

export const flow = {
    title: 'Flow',
    subtitle: 'Edge dragging, app windows overview, app assignments, fullscreen workspaces',
    fill(page, settings, window, main) {
        const group = new Adw.PreferencesGroup({title: 'Workspaces'});
        page.add(group);
        for (const [key, title, subtitle] of SWITCHES)
            group.add(switchRow(settings, key, title, subtitle));

        const shortcuts = new Adw.PreferencesGroup({title: 'Shortcuts', description: 'Select one, then press the new keys'});
        page.add(shortcuts);
        for (const [key, title, subtitle] of SHORTCUTS)
            shortcuts.add(shortcutRow(window, settings, key, title, subtitle));

        const apps = new Adw.PreferencesGroup({
            title: 'App assignments',
            description: 'New windows of these apps open on their workspace. Windows that are already open stay where they are',
        });
        page.add(apps);
        apps.add(switchRow(settings, 'assign-apps', 'Use assignments', ''));
        apps.add(switchRow(settings, 'assign-follow', 'Switch to the workspace',
            'Off opens the window there and leaves you where you are'));
        listAssignments(apps, settings, window, main);
    },
};

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function listAssignments(group, settings, window, main) {
    let rows = [], pending = 0;
    const rules = () => settings.get_value('assignments').deepUnpack();
    const save = all => settings.set_value('assignments', new GLib.Variant('a{ss}', all));
    const workspaces = () => main.get_value('workspaces').deepUnpack()
        .map(([id, name], i) => ({id, name: displayName(name, i)}));

    const add = new Adw.ActionRow({title: 'Add an app…', activatable: true});
    add.add_prefix(new Gtk.Image({icon_name: 'list-add-symbolic'}));
    add.connect('activated', () => chooseApp(window, new Set(Object.keys(rules())), id =>
        save({...rules(), [id]: workspaces()[0]?.id ?? ''})));

    const fill = () => {
        [...rows, add].forEach(row => row.get_parent() && group.remove(row));
        const installed = new Map(Gio.AppInfo.get_all().map(app => [app.get_id(), app]));
        const all = workspaces();
        rows = Object.entries(rules()).map(([id, target]) => assignmentRow(id, installed.get(id), all, target, {
            change: to => save({...rules(), [id]: to}),
            remove: () => {
                const rest = rules();
                delete rest[id];
                save(rest);
            },
        })).sort((a, b) => a.title.localeCompare(b.title));
        [...rows, add].forEach(row => group.add(row));
    };
    // not while the row that made the change is still handling it
    const refill = () => {
        pending ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            pending = 0;
            fill();
            return GLib.SOURCE_REMOVE;
        });
    };
    const ids = [settings.connect('changed::assignments', refill), main.connect('changed::workspaces', refill)];
    group.connect('destroy', () => {
        settings.disconnect(ids[0]);
        main.disconnect(ids[1]);
        if (pending)
            GLib.source_remove(pending);
    });
    fill();
}

function assignmentRow(id, app, workspaces, target, {change, remove}) {
    const at = workspaces.findIndex(w => w.id === target);
    const names = workspaces.map(w => w.name);
    const row = new Adw.ComboRow({
        title: GLib.markup_escape_text(app?.get_name() ?? id, -1),
        subtitle: at < 0 ? 'Asleep: its workspace was deleted. Choose another'
            : app ? '' : 'This app is not installed',
        model: Gtk.StringList.new(at < 0 ? ['Deleted', ...names] : names),
        selected: Math.max(at, 0),
    });
    const icon = app?.get_icon();
    row.add_prefix(new Gtk.Image({...icon ? {gicon: icon} : {icon_name: 'application-x-executable'}, pixel_size: 32}));
    row.connect('notify::selected', () => {
        const chosen = workspaces[row.selected - (at < 0 ? 1 : 0)];
        if (chosen)
            change(chosen.id);
    });
    const button = new Gtk.Button({
        icon_name: 'user-trash-symbolic', tooltip_text: 'Remove assignment', valign: Gtk.Align.CENTER, css_classes: ['flat'],
    });
    button.connect('clicked', remove);
    row.add_suffix(button);
    return row;
}

function chooseApp(window, taken, choose) {
    const page = new Adw.PreferencesPage();
    const group = new Adw.PreferencesGroup();
    page.add(group);
    const search = new Gtk.SearchEntry({placeholder_text: 'Search apps', hexpand: true});
    const list = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'], margin_top: 12});
    list.set_placeholder(new Gtk.Label({label: 'No app matches', margin_top: 24, margin_bottom: 24}));
    group.add(search);
    group.add(list);
    const apps = Gio.AppInfo.get_all()
        .filter(app => app.should_show() && !taken.has(app.get_id()))
        .sort((a, b) => a.get_name().localeCompare(b.get_name()));
    for (const app of apps) {
        const row = new Adw.ActionRow({title: GLib.markup_escape_text(app.get_name(), -1), activatable: true});
        row.add_prefix(new Gtk.Image({gicon: app.get_icon(), pixel_size: 32}));
        row.connect('activated', () => {
            choose(app.get_id());
            window.pop_subpage();
        });
        row._name = app.get_name().toLowerCase();
        list.append(row);
    }
    list.set_filter_func(row => row._name.includes(search.text.trim().toLowerCase()));
    search.connect('search-changed', () => list.invalidate_filter());

    const view = new Adw.ToolbarView({content: page});
    view.add_top_bar(new Adw.HeaderBar());
    window.push_subpage(new Adw.NavigationPage({title: 'Add an app', child: view}));
    search.grab_focus();
}
