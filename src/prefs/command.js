// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {argvText, cleanCommands, cleanProjects, parseArgv} from '../modules/command/commands.js';
import {shortcutRow} from './shortcut.js';

const SOURCES = {
    apps: 'Apps and their actions', windows: 'Open windows', workspaces: 'Workspaces', profiles: 'Profiles',
    actions: 'Spaces actions and modules', system: 'System: lock, log out, power', files: 'Files and settings (GNOME search)',
    calculator: 'Calculator', clipboard: 'Clipboard history', commands: 'Own commands', projects: 'Project folders',
};

export function fill(page, settings, window) {
    const toast = title => window.add_toast(new Adw.Toast({title, use_markup: false}));

    const keys = new Adw.PreferencesGroup({title: 'Shortcuts', description: 'Select one, then press the new keys'});
    page.add(keys);
    keys.add(shortcutRow(window, settings, 'command-open', 'Open the palette'));
    keys.add(shortcutRow(window, settings, 'command-clipboard', 'Open on the clipboard history'));

    const sources = new Adw.PreferencesGroup({title: 'Search in', description: 'What the palette looks through'});
    page.add(sources);
    for (const [id, title] of Object.entries(SOURCES)) {
        const row = new Adw.SwitchRow({title, active: !settings.get_strv('off').includes(id)});
        row.connect('notify::active', () => {
            const off = settings.get_strv('off').filter(s => s !== id);
            settings.set_strv('off', row.active ? off : [...off, id]);
        });
        sources.add(row);
    }

    const clip = new Adw.PreferencesGroup({title: 'Clipboard history'});
    page.add(clip);
    const history = new Adw.SwitchRow({
        title: 'Remember what I copy',
        subtitle: 'Text only, the last 30, in memory only. Passwords from password managers are skipped. ' +
            'Forgotten when the session locks or this is turned off. Type “clip ” in the palette to see it',
    });
    settings.bind('clipboard-history', history, 'active', Gio.SettingsBindFlags.DEFAULT);
    clip.add(history);

    listGroup(page, window, {
        title: 'Own commands', description: 'A program and its arguments. They are never run through a shell',
        key: 'commands', clean: cleanCommands, add: 'Add command',
        title_of: c => c.name, subtitle_of: c => argvText(c.argv) + (c.ask ? ' · asks first' : ''),
        dialog: addCommand, remove: (items, i) => items.filter((_, n) => n !== i).map(c => [c.name, c.argv, c.ask]),
        append: (items, c) => [...items.map(i => [i.name, i.argv, i.ask]), c],
        type: 'a(sasb)',
    }, settings, toast);
    listGroup(page, window, {
        title: 'Project folders', description: 'Each opens in Files, the terminal, and the editor below',
        key: 'projects', clean: cleanProjects, add: 'Add folder',
        title_of: p => p.name, subtitle_of: p => p.path,
        dialog: addProject, remove: (items, i) => items.filter((_, n) => n !== i).map(p => [p.name, p.path]),
        append: (items, p) => [...items.map(i => [i.name, i.path]), p],
        type: 'a(ss)',
    }, settings, toast);

    const programs = new Adw.PreferencesGroup({
        title: 'Programs for project folders',
        description: 'The terminal starts in the folder. The editor gets the folder as its last argument',
    });
    page.add(programs);
    for (const [key, title] of [['terminal', 'Terminal'], ['editor', 'Editor']]) {
        const row = new Adw.EntryRow({title, show_apply_button: true, text: argvText(settings.get_strv(key))});
        row.connect('apply', () => {
            const text = row.text.trim();
            const argv = text ? parseArgv(text) : [];
            if (argv)
                settings.set_strv(key, argv);
            else
                toast(`“${text}” is not a valid command`);
        });
        programs.add(row);
    }
}

// a group of rows made from one setting, with a button to add and a button on each row to remove
function listGroup(page, window, o, settings, toast) {
    const group = new Adw.PreferencesGroup({title: o.title, description: o.description});
    page.add(group);
    const add = new Gtk.Button({
        child: new Adw.ButtonContent({icon_name: 'list-add-symbolic', label: o.add}), css_classes: ['flat'], valign: Gtk.Align.CENTER,
    });
    group.set_header_suffix(add);
    let rows = [];
    const show = () => {
        rows.forEach(r => group.remove(r));
        const items = o.clean(settings.get_value(o.key).deepUnpack());
        rows = items.map((item, i) => {
            const row = new Adw.ActionRow({use_markup: false, title: o.title_of(item), subtitle: o.subtitle_of(item), subtitle_lines: 1});
            const del = new Gtk.Button({icon_name: 'user-trash-symbolic', tooltip_text: 'Remove', valign: Gtk.Align.CENTER, css_classes: ['flat']});
            del.update_property([Gtk.AccessibleProperty.LABEL], [`Remove ${o.title_of(item)}`]);
            del.connect('clicked', () => settings.set_value(o.key, new GLib.Variant(o.type, o.remove(items, i))));
            row.add_suffix(del);
            group.add(row);
            return row;
        });
    };
    const id = settings.connect(`changed::${o.key}`, show);
    page.connect('destroy', () => settings.disconnect(id));
    show();
    add.connect('clicked', () => o.dialog(window, toast, value => {
        const items = o.clean(settings.get_value(o.key).deepUnpack());
        settings.set_value(o.key, new GLib.Variant(o.type, o.append(items, value)));
    }));
}

function form(window, heading, fields, done) {
    const dialog = new Adw.AlertDialog({heading});
    const box = new Gtk.ListBox({selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list']});
    fields.forEach(f => box.append(f));
    dialog.set_extra_child(box);
    dialog.add_response('cancel', 'Cancel');
    dialog.add_response('add', 'Add');
    dialog.set_response_appearance('add', Adw.ResponseAppearance.SUGGESTED);
    dialog.connect('response', (_, response) => response === 'add' && done());
    dialog.present(window);
    return dialog;
}

function addCommand(window, toast, save) {
    const name = new Adw.EntryRow({title: 'Name'});
    const command = new Adw.EntryRow({title: 'Command, for example: gnome-calculator --mode=basic'});
    const ask = new Adw.SwitchRow({title: 'Ask first', subtitle: 'Confirm before it runs', active: true});
    form(window, 'Add a command', [name, command, ask], () => {
        const argv = parseArgv(command.text.trim());
        if (!name.text.trim() || !argv)
            toast('Give it a name and a valid command');
        else
            save([name.text.trim(), argv, ask.active]);
    });
}

function addProject(window, toast, save) {
    const name = new Adw.EntryRow({title: 'Name'});
    const folder = new Adw.ActionRow({title: 'Folder', subtitle: 'Choose…', activatable: true});
    let path = '';
    folder.connect('activated', () => new Gtk.FileDialog({title: 'Project folder'}).select_folder(window, null, (dialog, res) => {
        try {
            path = dialog.select_folder_finish(res).get_path();
            folder.subtitle = path;
            if (!name.text)
                name.text = GLib.path_get_basename(path);
        } catch (e) {
            // cancelled
        }
    }));
    form(window, 'Add a project folder', [name, folder], () => {
        if (!name.text.trim() || !path)
            toast('Give it a name and choose a folder');
        else
            save([name.text.trim(), path]);
    });
}
