// The Command module: palette, sources, search providers, calculator, clipboard, own commands, confirmation, lifecycle.
// run: SIZE=1920x1080,1280x720 KILL=480
// run: SIZE=1280x720 KILL=300
// expect: command failed on a key|command source|command search source|test failure, expected|could not run a result|D-Bus search provider
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, frameTimes, log, pointer, press, shot, sleep, SPACES, spaces, toggle, type, until} from '../harness/lib.js';

const data = GLib.get_user_data_dir();
const SIZE = GLib.getenv('SIZE');
const read = path => (GLib.file_test(path, GLib.FileTest.EXISTS) ? new TextDecoder().decode(GLib.file_get_contents(path)[1]) : '');
const windows = () => global.display.list_all_windows().filter(w => w.get_frame_rect().width);
const win = prefix => windows().find(w => w.title.startsWith(prefix));
const typed = () => (global.display.focus_window?.title ?? '').split('|')[1] ?? null;
const ws = global.workspace_manager;
const now = () => global.get_current_time();
const launches = () => read(`${data}/launches`).split('\n').filter(Boolean);

// ---- what the test installs: two apps, a text field client, a fake GNOME search provider
function install() {
    GLib.mkdir_with_parents(`${data}/applications`, 0o700);
    GLib.file_set_contents(`${data}/app.js`, `imports.gi.versions.Gtk = '4.0';
const {Gtk, Gio} = imports.gi;
const [id, ...titles] = ARGV;
const app = new Gtk.Application({application_id: 'test.' + id, flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('startup', () => {
    const stream = Gio.File.new_for_path('${data}/launches').append_to(Gio.FileCreateFlags.NONE, null);
    stream.write(titles.join(' ') + '@' + id + '\\n', null);
    stream.close(null);
});
app.connect('activate', () => titles.forEach(base => {
    const title = base === 'new' ? id + ' extra' : base;
    const w = new Gtk.ApplicationWindow({application: app, title, default_width: 500, default_height: 300});
    const e = new Gtk.Entry();
    w.set_child(e);
    e.connect('changed', () => (w.title = title + '|' + e.text));
    w.present();
    e.grab_focus();
}));
app.run([]);`);
    const run = (...args) => `env WAYLAND_DISPLAY=spikes-0 GDK_BACKEND=wayland gjs ${data}/app.js ${args.join(' ')}`;
    GLib.file_set_contents(`${data}/applications/test.Zebra.desktop`, `[Desktop Entry]
Type=Application
Name=Zebra Notes
Comment=Notes
Icon=org.gnome.TextEditor
Exec=${run('Zebra', "'Zebra window'")}
Actions=new-window;private;

[Desktop Action new-window]
Name=New Window
Exec=${run('Zebra', 'new')}

[Desktop Action private]
Name=Private Zebra
Exec=${run('Zebra', "'Private window'")}
`);
    GLib.file_set_contents(`${data}/applications/test.Quokka.desktop`, `[Desktop Entry]
Type=Application
Name=Quokka Reader
Icon=org.gnome.Evince
Exec=${run('Quokka', "'Quokka window'")}
`);
}

// a GNOME search provider over D-Bus: "quick", "slow" (1 s), "late" (4 s, past the palette's patience), "fail"
function provider() {
    const bin = `${data}/provider.js`;
    GLib.file_set_contents(bin, `const {Gio, GLib} = imports.gi;
const XML = '<node><interface name="org.gnome.Shell.SearchProvider2">' +
  '<method name="GetInitialResultSet"><arg type="as" direction="in"/><arg type="as" direction="out"/></method>' +
  '<method name="GetSubsearchResultSet"><arg type="as" direction="in"/><arg type="as" direction="in"/><arg type="as" direction="out"/></method>' +
  '<method name="GetResultMetas"><arg type="as" direction="in"/><arg type="aa{sv}" direction="out"/></method>' +
  '<method name="ActivateResult"><arg type="s" direction="in"/><arg type="as" direction="in"/><arg type="u" direction="in"/></method>' +
  '<method name="LaunchSearch"><arg type="as" direction="in"/><arg type="u" direction="in"/></method></interface></node>';
const note = line => { const s = Gio.File.new_for_path('${data}/provider.log').append_to(Gio.FileCreateFlags.NONE, null); s.write(line + '\\n', null); s.close(null); };
const impl = {
    GetInitialResultSetAsync([terms], invocation) {
        note('ask ' + terms.join(' '));
        const t = terms[0];
        if (t.startsWith('fail')) { invocation.return_dbus_error('org.spaces.Failed', 'on purpose'); return; }
        const delay = t.startsWith('slow') ? 1000 : t.startsWith('late') ? 4000 : 0;
        const answer = () => { invocation.return_value(new GLib.Variant('(as)', [t.startsWith('none') ? [] : [t + '-1', t + '-2']])); return GLib.SOURCE_REMOVE; };
        if (delay) GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, answer); else answer();
    },
    GetSubsearchResultSetAsync(args, invocation) { invocation.return_value(new GLib.Variant('(as)', [[]])); },
    GetResultMetasAsync([ids], invocation) {
        invocation.return_value(new GLib.Variant('(aa{sv})', [ids.map(id => ({
            id: new GLib.Variant('s', id), name: new GLib.Variant('s', 'Found ' + id),
            description: new GLib.Variant('s', '/home/test/' + id), gicon: new GLib.Variant('s', 'folder-symbolic')}))]));
    },
    ActivateResult(id, terms) { note('activate ' + id); },
    LaunchSearch() {},
};
const object = Gio.DBusExportedObject.wrapJSObject(XML, impl);
Gio.bus_own_name(Gio.BusType.SESSION, 'org.spaces.TestSearch', Gio.BusNameOwnerFlags.NONE,
    c => object.export(c, '/org/spaces/TestSearch'), () => note('ready'), () => {});
new GLib.MainLoop(null, false).run();`);
    // GNOME looks for providers in the data directories of the system; the test adds its own
    const dir = `${data}/system/gnome-shell/search-providers`;
    GLib.mkdir_with_parents(dir, 0o700);
    GLib.file_set_contents(`${data}/applications/test.Search.desktop`, '[Desktop Entry]\nType=Application\nName=Test Source\nExec=true\nIcon=folder\n');
    GLib.file_set_contents(`${dir}/test.search-provider.ini`, `[Shell Search Provider]
DesktopId=test.Search.desktop
BusName=org.spaces.TestSearch
ObjectPath=/org/spaces/TestSearch
Version=2
`);
    GLib.file_set_contents(`${dir}/missing.search-provider.ini`, `[Shell Search Provider]
DesktopId=test.NoSuchApp.desktop
BusName=org.spaces.Nobody
ObjectPath=/org/spaces/Nobody
Version=2
`);
    const real = GLib.get_system_data_dirs;
    GLib.get_system_data_dirs = () => [...real(), `${data}/system`];
    const process = Gio.Subprocess.new(['gjs', '-m', bin], Gio.SubprocessFlags.NONE);
    return process;
}

const ctx = {};
const palette = () => ctx.module._palette;
const open = async (text = '') => {
    await press(Clutter.KEY_Super_L, Clutter.KEY_slash);
    if (text)
        await type(text);
};
const isOpen = () => palette().isOpen;
const titles = () => palette()._items.map(i => i.title);
const selected = () => palette()._items.find(i => i.id === palette()._selected);
const shown = () => palette()._rows.map(r => r.get_first_child().opacity).join('');
const settle = ms => sleep(ms);
// the desktop still answers the keyboard: a letter typed now reaches the focused client
async function alive(name) {
    const before = typed();
    await type('j');
    check(`${name}: keyboard works afterwards`, before !== null && await until(() => typed() === `${before}j`, 2000), `${before} -> ${typed()}`);
}
async function closeAny() {
    if (isOpen()) {
        await press(Clutter.KEY_Escape);
        await until(() => !isOpen(), 1000);
    }
}
const notices = () => Main.messageTray.getSources().flatMap(s => s.notifications.map(n => `${n.title} ${n.body}`)).join('\n');

export async function run({openWindow}) {
    Main.overview.hide();
    install();
    const service = provider();
    ctx.service = service;
    await until(() => read(`${data}/provider.log`).includes('ready'), 10000);
    const ext = await spaces('command');
    ctx.ext = ext;
    ctx.module = ext._modules.get('command');
    check('command runs', !!ctx.module, [...ext._modules.errors.values()].join());
    if (!ctx.module)
        return;
    await until(() => Shell_has('test.Zebra.desktop'), 5000);

    await basics();
    service.force_exit();
}
const Shell_has = id => global.display && imports.gi.Shell.AppSystem.get_default().lookup_app(id);

async function basics() {
    const app = imports.gi.Shell.AppSystem.get_default().lookup_app('test.Zebra.desktop');
    app.activate();
    await until(() => win('Zebra window'), 15000);
    check('the client opened', !!win('Zebra window'));
    await sleep(500);
    const client = win('Zebra window');
    check('the client has the keyboard', global.display.focus_window === client);
    await open();
    check('opens on Super+/', isOpen());
    await shot('command-probe');
    await closeAny();
}
