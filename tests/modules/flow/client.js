// SPDX-License-Identifier: GPL-2.0-or-later
// Stand-in apps for Flow's tests: a .desktop file each, and a GTK program that does what it is told on stdin.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SPACES, sleep, spaces, until} from '../../harness/lib.js';

const DATA = GLib.get_user_data_dir();
const PROGRAM = `imports.gi.versions.Gtk = '4.0';
const {Gtk, Gio, GLib, Gdk} = imports.gi;
const app = new Gtk.Application({application_id: ARGV[0], flags: Gio.ApplicationFlags.NON_UNIQUE});
const all = {};
const open = (title, parent, size) => {
    const [w, h] = (size ?? '600x400').split('x').map(Number);
    const window = all[title] = new Gtk.Window({application: parent ? null : app, title, default_width: w, default_height: h,
        transient_for: parent ? all[parent] : null, modal: !!parent});
    const text = 'The quick brown fox jumps over the lazy dog. '.repeat(20);
    const box = new Gtk.Box({orientation: 1, spacing: 12, margin_top: 18, margin_start: 18, margin_end: 18});
    box.append(new Gtk.Label({label: title, css_classes: ['title-1'], xalign: 0}));
    box.append(new Gtk.Label({label: text, wrap: true, xalign: 0}));
    window.child = box;
    return window;
};
const commands = {
    open: (t, size) => open(t, null, size).present(),
    full: t => { const w = open(t); w.fullscreen(); w.present(); },
    dialog: (t, parent) => open(t, parent, '240x120').present(),
    fullscreen: t => all[t].fullscreen(),
    unfullscreen: t => all[t].unfullscreen(),
    title: (t, to) => (all[t].title = to),
    close: t => { all[t].destroy(); delete all[t]; },
};
app.connect('activate', () => {
    app.hold();
    const input = new Gio.DataInputStream({base_stream: new imports.gi.GioUnix.InputStream({fd: 0})});
    const next = () => input.read_line_async(0, null, (s, r) => {
        const [line] = s.read_line_finish_utf8(r);
        if (line === null) { app.quit(); return; }
        const [name, ...args] = line.split('|');
        commands[name](...args);
        next();
    });
    next();
});
app.run([]);`;

export class Client {
    constructor(name) {
        this.id = `test.${name}`;
        this._windows = 0;
    }

    async start() {
        GLib.mkdir_with_parents(`${DATA}/applications`, 0o700);
        GLib.file_set_contents(`${DATA}/client.js`, PROGRAM);
        GLib.file_set_contents(`${DATA}/applications/${this.id}.desktop`,
            `[Desktop Entry]\nType=Application\nName=${this.id.slice(5)}\nIcon=utilities-terminal\nExec=true\n`);
        await until(() => Shell.AppSystem.get_default().lookup_app(`${this.id}.desktop`));
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE});
        launcher.setenv('WAYLAND_DISPLAY', 'spikes-0', true);
        launcher.setenv('GDK_BACKEND', 'wayland', true);
        this._process = launcher.spawnv(['gjs', `${DATA}/client.js`, this.id]);
        this._input = this._process.get_stdin_pipe();
        return this;
    }

    tell(...words) {
        this._input.write_all(`${words.join('|')}\n`, null);
    }

    // opens a window and waits until it is on screen; returns the Meta.Window
    async open(title, ...rest) {
        this.tell('open', title, ...rest);
        return this.shown(title);
    }

    async shown(title) {
        await until(() => find(title)?.get_frame_rect().width > 0, 20000);
        await sleep(400);
        return find(title);
    }

    quit() {
        this._process.force_exit();
    }
}

export const find = title => global.display.list_all_windows().find(w => w.title === title);
export const wm = global.workspace_manager;
export const at = i => wm.get_workspace_by_index(i);
export const active = () => wm.get_active_workspace_index();
export const names = ext => Array.from({length: wm.n_workspaces}, (_, i) => ext._workspaces.name(i)).join('|');
export const go = async i => {
    at(i).activate(global.get_current_time());
    await sleep(500);
};

// Spaces with only Flow on, workspaces Code, Web, Music, Mail, and shortcuts Super+F1 to F4
export async function setup() {
    const ext = await spaces('flow');
    const settings = ext.getSettings('org.gnome.shell.extensions.spaces.flow');
    ['recent-workspace', 'app-overview', 'assign-app', 'toggle-sticky']
        .forEach((key, i) => settings.set_strv(key, [`<Super>F${i + 1}`]));
    while (wm.n_workspaces < 4)
        wm.append_new_workspace(false, global.get_current_time());
    ['Code', 'Web', 'Music', 'Mail'].forEach((name, i) => ext._workspaces.rename(at(i), name));
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await sleep(300);
    // the first button press of a new virtual mouse never reaches a client
    const {pointer} = await import('../../harness/lib.js');
    await pointer.click(960, 600);
    return {ext, settings, flow: ext._modules.get('flow')};
}

// The frames of a headless Shell do not wait for a display, so animations run several times too fast.
// Slowed down, there is time to look at them half way.
export async function slowly(run) {
    const st = St.Settings.get();
    st.slow_down_factor = 30;
    await run();
    st.slow_down_factor = 1;
}

export const KEY = Object.fromEntries(['recent', 'overview', 'assign', 'sticky']
    .map((name, i) => [name, [Clutter.KEY_Super_L, Clutter[`KEY_F${i + 1}`]]]));

// Turns the module off and on n times with what() in between, and says what stayed behind.
export async function leftovers(ext, n, what = () => {}) {
    const count = () => [Main.uiGroup.get_n_children(), Main.layoutManager.uiGroup.get_n_children(),
        Main.overview.searchController._searchResults._providers.length, Main.modalCount ?? 0].join();
    const main = ext._settings;
    main.set_boolean('module-flow', false);
    await sleep(300);
    const before = count();
    for (let i = 0; i < n; i++) {
        main.set_boolean('module-flow', true);
        await what(i);
        main.set_boolean('module-flow', false);
    }
    await sleep(500);
    const after = count();
    main.set_boolean('module-flow', true);
    await sleep(200);
    return before === after ? '' : `${before} -> ${after}`;
}
export {SPACES};
