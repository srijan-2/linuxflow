// SPDX-License-Identifier: GPL-2.0-or-later
// Apps for the dock's tests: a .desktop file each, started by the Shell like any other.
// Every activation opens a window called "Name 1", "Name 2", ...; a "single" app only ever has one.
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {pointer, sleep, spaces, until} from '../../harness/lib.js';

const DATA = GLib.get_user_data_dir();
const PROGRAM = `imports.gi.versions.Gtk = '4.0';
const {Gtk, Gio, GLib} = imports.gi;
const [id, kind] = ARGV;
const app = new Gtk.Application({application_id: id});
let n = 0;
app.connect('activate', () => {
    if (kind === 'single' && n) { app.active_window?.present(); return; }
    const title = id.slice(5) + ' ' + ++n;
    const box = new Gtk.Box({orientation: 1, spacing: 12, margin_top: 18, margin_start: 18, margin_end: 18});
    box.append(new Gtk.Label({label: title, css_classes: ['title-1'], xalign: 0}));
    box.append(new Gtk.Label({label: 'The quick brown fox jumps over the lazy dog. '.repeat(20), wrap: true, xalign: 0}));
    new Gtk.ApplicationWindow({application: app, title, default_width: 600, default_height: 400, child: box}).present();
});
app.run([]);`;

export const ICONS = {
    Files: 'org.gnome.Nautilus', Web: 'firefox', Term: 'org.gnome.Terminal', Calc: 'org.gnome.Calculator',
    Photos: 'org.gnome.eog', Text: 'org.gnome.TextEditor', Music: 'rhythmbox', Mail: 'thunderbird',
};

export const id = name => `test.${name}.desktop`;
export const app = name => Shell.AppSystem.get_default().lookup_app(id(name));
export const find = title => global.display.list_all_windows().find(w => w.title === title);
export const wm = global.workspace_manager;
export const at = i => wm.get_workspace_by_index(i);

export async function install(names, singles = []) {
    GLib.mkdir_with_parents(`${DATA}/applications`, 0o700);
    GLib.file_set_contents(`${DATA}/dock-app.js`, PROGRAM);
    for (const name of names) {
        const single = singles.includes(name);
        const run = `env WAYLAND_DISPLAY=spikes-0 GDK_BACKEND=wayland gjs ${DATA}/dock-app.js test.${name} ${single ? 'single' : ''}`;
        GLib.file_set_contents(`${DATA}/applications/${id(name)}`, `[Desktop Entry]
Type=Application
Name=${name}
Icon=${ICONS[name] ?? 'application-x-executable'}
Exec=${run}
${single ? '' : `Actions=new-window;

[Desktop Action new-window]
Name=New Window
Exec=${run}
`}`);
    }
    await until(() => names.every(app));
}

export async function start(name) {
    const before = app(name).get_n_windows();
    app(name).open_new_window(-1);
    await until(() => app(name).get_n_windows() > before && app(name).get_windows().every(w => w.get_frame_rect().width > 0), 20000);
    await sleep(500);
    return app(name).get_windows()[0];
}

export const pin = names => global.settings.set_strv('favorite-apps', names.map(id));

// Spaces with the dock and these pinned apps, on four workspaces, nothing else on screen
export async function setup(names, {singles = [], others = [], modules = ['dock']} = {}) {
    await install([...names, ...others], singles);
    pin(names);
    const ext = await spaces(...modules);
    while (wm.n_workspaces < 4)
        wm.append_new_workspace(false, global.get_current_time());
    ['Code', 'Web', 'Music', 'Mail'].forEach((name, i) => ext._workspaces.rename(at(i), name));
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await pointer.click(960, 300); // the first press of a new virtual mouse never reaches a client
    await sleep(500);
    return {ext, settings: ext.getSettings('org.gnome.shell.extensions.spaces.dock'), dock: ext._modules.get('dock')};
}

// looking inside: the icon of an app
export const icon = (dock, name) => dock._bar._items.get(name === 'app-grid' ? name : id(name));
// the middle of an icon as it rests; the lens keeps the point under the pointer in place
export const place = (dock, name) => {
    const bar = dock._bar, item = icon(dock, name);
    const [left, top] = item.get_transformed_position();
    const {x, y, size} = item.box;
    const along = bar._middle + bar._parts.find(p => p.actor === item).to;
    return bar._vertical ? [left + x + size / 2, bar._root.y + along] : [bar._root.x + along, top + y + size / 2];
};
