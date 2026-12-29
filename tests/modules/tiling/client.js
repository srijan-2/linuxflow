// SPDX-License-Identifier: GPL-2.0-or-later
// Windows for Tiling's tests: like those of Flow's, plus fixed, stubborn and restless ones.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {pointer, press, sleep, spaces, until} from '../../harness/lib.js';
import {Client} from '../flow/client.js';

const DATA = GLib.get_user_data_dir();
// open|title|600x400[|fixed or min=900x500]   dialog|title|parent   size|title|700x500   close|title
const PROGRAM = `imports.gi.versions.Gtk = '4.0';
const {Gtk, Gio, GLib} = imports.gi;
const app = new Gtk.Application({application_id: ARGV[0], flags: Gio.ApplicationFlags.NON_UNIQUE});
const all = {};
const COLOURS = ['#3a6ea5', '#a5573a', '#4d8a5b', '#7a5aa0', '#a08a3a', '#3a8f8f'];
const css = new Gtk.CssProvider();
css.load_from_data(COLOURS.map((c, i) => '.c' + i + ' { background: linear-gradient(135deg, ' + c + ', shade(' + c + ', 1.35)); color: white; font-size: 40px; font-weight: 700; }').join(''), -1);
const commands = {
    open(title, size, how) {
        const [w, h] = (size || '600x400').split('x').map(Number);
        const window = all[title] = new Gtk.Window({application: app, title, default_width: w, default_height: h});
        const label = new Gtk.Label({label: title, css_classes: ['c' + (Object.keys(all).length - 1) % COLOURS.length], vexpand: true, hexpand: true});
        window.child = label;
        if (how === 'fixed') { label.set_size_request(w, h); window.resizable = false; }
        if (how?.startsWith('min=')) label.set_size_request(...how.slice(4).split('x').map(Number));
        window.present();
    },
    dialog(title, parent) {
        all[title] = new Gtk.Window({title, transient_for: all[parent], modal: true, default_width: 240, default_height: 120});
        all[title].present();
    },
    size(title, min) { all[title].child.set_size_request(...min.split('x').map(Number)); },
    fullscreen: t => all[t].fullscreen(),
    unfullscreen: t => all[t].unfullscreen(),
    close: t => { all[t].destroy(); delete all[t]; },
};
app.connect('activate', () => {
    Gtk.StyleContext.add_provider_for_display(imports.gi.Gdk.Display.get_default(), css, 800);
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

export class Apps extends Client {
    async start() {
        GLib.mkdir_with_parents(`${DATA}/applications`, 0o700);
        GLib.file_set_contents(`${DATA}/tiles.js`, PROGRAM);
        GLib.file_set_contents(`${DATA}/applications/${this.id}.desktop`,
            `[Desktop Entry]\nType=Application\nName=${this.id.slice(5)}\nIcon=utilities-terminal\nExec=true\n`);
        await until(() => Shell.AppSystem.get_default().lookup_app(`${this.id}.desktop`));
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE});
        launcher.setenv('WAYLAND_DISPLAY', 'spikes-0', true);
        launcher.setenv('GDK_BACKEND', 'wayland', true);
        this._process = launcher.spawnv(['gjs', `${DATA}/tiles.js`, this.id]);
        this._input = this._process.get_stdin_pipe();
        return this;
    }
}

const {KEY_Super_L: SUPER, KEY_Control_L: CTRL} = Clutter;
export const KEYS = {
    'tile-top': 't', 'tile-bottom': 'b', 'tile-top-left': 'u', 'tile-top-right': 'i', 'tile-bottom-left': 'j',
    'tile-bottom-right': 'k', 'center-window': 'c', 'group-window': 'g',
};
// tap('tile-top') presses the suggested shortcut; tap('Left') Super and an arrow
export async function tap(name) {
    const letter = KEYS[name];
    await (letter ? press(CTRL, SUPER, Clutter[`KEY_${letter}`]) : press(SUPER, Clutter[`KEY_${name}`]));
    await sleep(700);
}

export const rect = w => {
    const r = w.get_frame_rect();
    return `${r.x},${r.y} ${r.width}x${r.height}`;
};
export const focus = async w => {
    w.activate(global.get_current_time());
    await sleep(250);
};
export const stack = () => global.display.sort_windows_by_stacking(
    global.display.list_all_windows().filter(w => w.window_type === Meta.WindowType.NORMAL)).map(w => w.title).join('');

// takes a window by its title bar to a place, and holds it there
export async function carry(w, x, y, {grip = 150, steps = 12} = {}) {
    await focus(w);
    const r = w.get_frame_rect();
    await pointer.move(r.x + grip, r.y + 18);
    await sleep(450); // or it is a double click
    await pointer.button(true);
    await pointer.move(x, y, steps);
    await sleep(150);
}
export const drop = async () => {
    await pointer.button(false);
    await sleep(800);
};

// Spaces with these modules, the suggested shortcuts, and settings of Tiling as given
export async function setup(options = {}, ...modules) {
    const ext = await spaces('tiling', ...modules);
    const settings = ext.getSettings('org.gnome.shell.extensions.spaces.tiling');
    for (const [name, letter] of Object.entries(KEYS))
        settings.set_strv(name, [`<Control><Super>${letter}`]);
    settings.set_strv('switch-here', ['<Control><Super>Tab']);
    for (const [name, value] of Object.entries(options))
        settings[typeof value === 'number' ? 'set_int' : 'set_boolean'](name, value);
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await sleep(300);
    await pointer.click(960, 600);
    return {ext, settings, tiling: () => ext._modules?.get('tiling')};
}
