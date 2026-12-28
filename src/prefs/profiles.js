// SPDX-License-Identifier: GPL-2.0-or-later
// The Profiles page. Works on the files directly (store.js); the Shell notices by itself.
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {Store} from '../store.js';

// settings: the main ones and those of the profiles
export function profilesPage(window, settings, own) {
    const page = new Adw.PreferencesPage({title: 'Profiles', icon_name: 'user-bookmarks-symbolic'});
    const toast = title => window.add_toast(new Adw.Toast({title, use_markup: false}));
    const store = new Store(settings, own, path => toast(`A damaged profile was set aside as ${path}`));
    window.connect('close-request', () => {
        store.destroy();
        if (pending)
            GLib.source_remove(pending);
        return false;
    });
    // runs something that may fail and says so
    const attempt = run => {
        try {
            return run();
        } catch (e) {
            toast(e.message);
            return undefined;
        }
    };

    const list = new Adw.PreferencesGroup({
        title: 'Saved profiles',
        description: 'Workspaces, apps and window places. Documents, tabs and running commands are not kept.',
    });
    page.add(list);
    const add = new Gtk.Button({
        child: new Adw.ButtonContent({icon_name: 'document-open-symbolic', label: 'Import…'}),
        css_classes: ['flat'], valign: Gtk.Align.CENTER,
    });
    add.connect('clicked', () => choose(window, 'open', 'Import a profile', null, path =>
        attempt(() => {
            const {name, windows} = store.load(store.importFrom(path));
            const apps = [...new Set(windows.map(w => w.appId.replace(/\.desktop$/, '')))];
            const dialog = new Adw.AlertDialog({
                heading: `Imported “${name}”`,
                body: `Restoring it opens ${apps.length === 1 ? 'this app' : 'these apps'}, if installed:\n` +
                    apps.slice(0, 12).join('\n') + (apps.length > 12 ? `\nand ${apps.length - 12} more` : ''),
            });
            dialog.add_response('ok', 'OK');
            dialog.present(window);
        })));
    list.set_header_suffix(add);

    const options = new Adw.PreferencesGroup({title: 'Restoring'});
    page.add(options);
    const login = new Adw.ComboRow({title: 'Restore at login', subtitle: 'Once after you log in'});
    options.add(login);
    for (const [key, title, subtitle] of [
        ['park', 'Set other windows aside', 'Open windows that are not in the profile get a workspace of their own'],
        ['new-windows', 'Open missing windows', 'Asks apps that have too few for new ones, which are usually empty'],
    ]) {
        const row = new Adw.SwitchRow({title, subtitle});
        own.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        options.add(row);
    }

    let rows = [];
    let choices = []; // what each line of the login list means to setLogin()
    let filling = false;
    let shown = ''; // in the login list
    let pending = 0;
    login.connect('notify::selected', () => {
        if (!filling && login.selected < choices.length)
            attempt(() => store.setLogin(choices[login.selected]));
    });
    const refresh = () => {
        const profiles = store.list();
        rows.forEach(row => list.remove(row));
        rows = profiles.map(profile => profileRow(window, store, profile, attempt));
        if (!rows.length)
            rows = [new Adw.ActionRow({title: 'None yet', subtitle: 'Save one from the Spaces menu in the top bar'})];
        rows.forEach(row => list.add(row));

        const chosen = !settings.get_boolean('auto-restore') ? null : own.get_string('login');
        const names = ['Off', 'Last used', ...profiles.map(p => p.name)];
        filling = true;
        choices = [null, '', ...profiles.map(p => p.id)];
        if (names.join('\n') !== shown)
            login.model = Gtk.StringList.new(names);
        shown = names.join('\n');
        login.selected = Math.max(choices.indexOf(chosen), 0);
        filling = false;
    };
    // later, because GTK does not survive a list that changes while one of its lines is being picked
    store.watch(() => {
        pending ||= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            pending = 0;
            refresh();
            return GLib.SOURCE_REMOVE;
        });
    });
    refresh();
    return page;
}

function profileRow(window, store, {id, name, savedAt, windows, login}, attempt) {
    const time = Date.parse(savedAt);
    const row = new Adw.ActionRow({title: name, use_markup: false, subtitle: [
        `${windows} ${windows === 1 ? 'window' : 'windows'}`,
        Number.isNaN(time) ? '' : `saved ${GLib.DateTime.new_from_unix_local(time / 1000).format('%-d %B %Y, %H:%M')}`,
        login ? 'restored at login' : '',
    ].filter(Boolean).join(' · ')});

    const actions = new Gio.SimpleActionGroup();
    const menu = new Gio.Menu();
    for (const [key, label, run] of [
        ['rename', 'Rename…', () => ask(window, 'Rename profile', name, text => attempt(() => store.rename(id, text)))],
        ['duplicate', 'Duplicate', () => attempt(() => store.duplicate(id))],
        ['export', 'Export…', () => choose(window, 'save', 'Export profile', `${name.replace(/\//g, '-')}.json`,
            path => attempt(() => store.exportTo(id, path)))],
        ['delete', 'Delete…', () => confirmDelete(window, name, () => attempt(() => store.remove(id)))],
    ]) {
        const action = new Gio.SimpleAction({name: key});
        action.connect('activate', run);
        actions.add_action(action);
        menu.append(label, `profile.${key}`);
    }
    row.insert_action_group('profile', actions);
    row.add_suffix(new Gtk.MenuButton({
        icon_name: 'view-more-symbolic', tooltip_text: `Actions for ${name}`, menu_model: menu,
        valign: Gtk.Align.CENTER, css_classes: ['flat'],
    }));
    return row;
}

function ask(window, heading, text, done) {
    const dialog = new Adw.AlertDialog({heading});
    const entry = new Adw.EntryRow({title: 'Name', text, activates_default: true});
    const box = new Gtk.ListBox({css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE});
    box.append(entry);
    dialog.extra_child = box;
    dialog.add_response('cancel', 'Cancel');
    dialog.add_response('save', 'Save');
    dialog.set_response_appearance('save', Adw.ResponseAppearance.SUGGESTED);
    dialog.default_response = 'save';
    dialog.connect('response', (_, response) => response === 'save' && done(entry.text));
    dialog.present(window);
    entry.grab_focus();
}

function confirmDelete(window, name, done) {
    const dialog = new Adw.AlertDialog({
        heading: `Delete “${name}”?`,
        body: 'The saved profile is removed for good. Open windows stay as they are.',
    });
    dialog.add_response('cancel', 'Cancel');
    dialog.add_response('delete', 'Delete');
    dialog.set_response_appearance('delete', Adw.ResponseAppearance.DESTRUCTIVE);
    dialog.connect('response', (_, response) => response === 'delete' && done());
    dialog.present(window);
}

function choose(window, kind, title, initial_name, done) {
    const filter = new Gtk.FileFilter({name: 'Profiles'});
    filter.add_pattern('*.json');
    const filters = new Gio.ListStore({item_type: Gtk.FileFilter});
    filters.append(filter);
    const dialog = new Gtk.FileDialog({title, filters, ...initial_name && {initial_name}});
    dialog[kind](window, null, (_, result) => {
        let file;
        try {
            file = dialog[`${kind}_finish`](result);
        } catch {
            return; // cancelled
        }
        done(file.get_path());
    });
}
