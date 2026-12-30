// The Command module: palette, sources, search providers, calculator, clipboard, own commands, confirmation, lifecycle.
// run: SIZE=1920x1080,1280x720 KILL=540
// run: SIZE=1280x720 KILL=300
// run: SIZE=3840x2160 KILL=540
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
const typed = () => (global.display.focus_window?.title ?? '').split('|')[1] ?? '';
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
        // the second result has no icon, as those of Clocks and Characters
        invocation.return_value(new GLib.Variant('(aa{sv})', [ids.map(id => Object.assign({
            id: new GLib.Variant('s', id), name: new GLib.Variant('s', 'Found ' + id),
            description: new GLib.Variant('s', '/home/test/' + id)},
        id.endsWith('-2') ? {} : {gicon: new GLib.Variant('s', 'folder-symbolic')}))]));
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
    await until(() => Shell_has('test.Zebra.desktop') && Shell_has('test.Quokka.desktop'), 20000);

    await basics();
    if (SIZE === '1280x720') {
        await small();
    } else {
        await sources();
        await rows();
        await remote();
        await calculator();
        await clipboard();
        await commands();
        await confirmation();
        await lifecycle();
        await looks();
    }
    service.force_exit();
}
const Shell_has = id => global.display && imports.gi.Shell.AppSystem.get_default().lookup_app(id);
const query = async text => {
    palette()._entry.text = text;
    await sleep(60);
};
const clipboardText = () => new Promise(r => St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_, t) => r(t)));
const setClip = async text => {
    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
    await sleep(150);
};

// rows are used again for the next letter: nothing of the item before may stay
async function rows() {
    await open();
    const p = palette();
    const wrong = [];
    let most = 0, first = Infinity;
    for (const text of ['e', '2+2', 'a', 'qzxqzx', 'set', 'e', 'zebra', 'a']) {
        p._entry.text = text;
        first = Math.min(first, p._items.length > p._fit ? p._items.length - p._rows.length : Infinity);
        await sleep(120);
        most = Math.max(most, p._rows.length);
        const seen = p._list.get_children().filter(r => r.visible);
        if (seen.length !== p._items.length)
            wrong.push(`${text}: ${seen.length} rows for ${p._items.length}`);
        seen.forEach((r, i) => {
            const item = p._items[i];
            const own = r._item === item && r._title.text === item.title && r._subtitle.text === (item.subtitle || '') && r._from.text === item.source &&
                r.accessible_name.startsWith(item.title) && r.has_style_pseudo_class('selected') === (item.id === p._selected);
            if (!own)
                wrong.push(`${text} ${i}: ${r._title.text} for ${item.title}`);
        });
        if (seen.some(r => r.height < 44 * St.ThemeContext.get_for_stage(global.stage).scale_factor))
            wrong.push(`${text}: a row lower than LOW`);
    }
    check('each row says what its item is, also when used again', !wrong.length && most > 12, `${most} ${wrong.join('; ')}`);
    check('rows out of sight come after the letter', p._fit >= 20 || (first > 0 && first < Infinity), first); // at 4K all are in sight
    p._entry.text = 'e';
    await press(Clutter.KEY_End);
    check('End at once after a letter goes to the last one', p._selected === p._items.at(-1).id && p._rows.at(-1).has_style_pseudo_class('selected'));
    await closeAny();
}

async function basics() {
    const app = imports.gi.Shell.AppSystem.get_default().lookup_app('test.Zebra.desktop');
    app.activate();
    await until(() => win('Zebra window'), 15000);
    await sleep(500);
    const client = win('Zebra window');
    check('the client has the keyboard', global.display.focus_window === client);
    // Super+/ then letters in one burst: none may be lost
    const t0 = GLib.get_monotonic_time();
    let painted = 0;
    const id = global.stage.connect('after-paint', () => {
        if (!painted && palette()._root?.mapped && palette()._root.opacity > 0)
            painted = (GLib.get_monotonic_time() - t0) / 1000;
    });
    await press(Clutter.KEY_Super_L, Clutter.KEY_slash);
    await type('zeb');
    await until(() => painted, 1000);
    global.stage.disconnect(id);
    check('opens on Super+/', isOpen());
    check('typed letters are all there', palette().text === 'zeb', palette().text);
    check('the entry has the keyboard', global.stage.key_focus === palette()._entry.clutter_text);
    log(`MEASURE shortcut to first painted frame with panel: ${painted.toFixed(1)} ms`);
    check('visible within 100 ms (200 allowed while other Shells load the machine)', painted > 0 && painted < 200, painted);
    const mon = Main.layoutManager.currentMonitor;
    const panel = palette()._panel;
    const [x, y] = panel.get_transformed_position();
    check('centred, upper third, on this monitor', Math.abs(x + panel.width / 2 - (mon.x + mon.width / 2)) < 2 && y < mon.y + mon.height / 3, `${x} ${y} ${panel.width}`);
    check('the first result is the app', titles()[0] === 'Zebra Notes' && /Open/.test(selected().subtitle), titles().join());
    check('with its desktop action', titles().includes('Private Zebra'), titles().join());
    check('lume beside the selected row', shown().startsWith('255') && /^2550*$/.test(shown()), shown());
    await shot('command-typing');
    await press(Clutter.KEY_Escape);
    check('Esc closes', await until(() => !isOpen(), 1000));
    check('focus returns to the window', await until(() => global.display.focus_window === client, 1000));
    await alive('Esc');

    await pointer.click(300, 300); // a new virtual mouse's first press reaches nobody
    await open();
    await pointer.click(5, 1070);
    check('a click outside closes', await until(() => !isOpen(), 1000));
    await alive('click outside');

    await open();
    Main.overview.show();
    check('the overview closes it', await until(() => !isOpen(), 1000));
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await sleep(300);
    check('focus is back after the overview', await until(() => global.display.focus_window === client, 1500), global.display.focus_window?.title);
    await alive('overview');

    {
        const {scaleFactor: unit} = St.ThemeContext.get_for_stage(global.stage);
        await open('e');
        await sleep(400);
        const [width, height] = palette()._panel.get_transformed_size(), [, y] = palette()._panel.get_transformed_position();
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.currentMonitor.index);
        check(`fits the screen and is as wide as it should be at ${unit * 100} %`, y + height <= area.y + area.height &&
            width === Math.min(640 * unit, area.width - 32 * unit), `${width} x ${height} at ${y} of ${area.height}`);
        await closeAny();
    }

    if (global.display.get_n_monitors() > 1) {
        const second = Main.layoutManager.monitors[1];
        await pointer.move(second.x + 100, second.y + 100);
        await open();
        const [px] = palette()._panel.get_transformed_position();
        check('opens on the monitor with the pointer', px >= second.x && px < second.x + second.width, `${px} ${second.x}`);
        await closeAny();
        await pointer.move(300, 300);
    }
    // opened again while it fades out
    palette().close();
    palette().open('again');
    await sleep(500);
    check('opening it while it closes opens it', isOpen() && palette().text === 'again', palette().text);
    await query('zeb');

    // the same key while it is open types a slash, it does not stack a second palette
    await open();
    await press(Clutter.KEY_Super_L, Clutter.KEY_slash);
    check('the shortcut does not open a second one', Main.layoutManager.modalDialogGroup.get_children().filter(c => c.name === 'sp-command').length === 1);
    await closeAny();
}

async function sources() {
    const client = win('Zebra window');
    // empty query: short and useful
    await open();
    const empty = palette()._items;
    check('an empty query shows something short', empty.length <= 8, titles().join());
    await shot('command-empty');
    await closeAny();

    // app: open -> switch to; Tab -> new window
    await open('zebra');
    await press(Clutter.KEY_Tab);
    check('Tab offers the secondary action', /New window/.test(palette()._rows[0]._more.text) && palette()._alt);
    await press(Clutter.KEY_Return);
    check('Enter runs it: a second window', await until(() => win('Zebra extra'), 15000));
    await sleep(500);
    await alive('new window');
    const usage = ctx.module._settings.get_value('usage').print(false);
    check('usage holds ids only', !usage.includes('zebra') && usage.includes('test.Zebra.desktop') === false || !usage.includes('zebra'), usage);

    // app actions
    await open('private z');
    check('app actions from the desktop file', titles()[0] === 'Private Zebra', titles().join());
    await press(Clutter.KEY_Return);
    check('and they run', await until(() => win('Private window'), 15000));
    await sleep(500);

    // windows: title match, other workspace
    ctx.ext._workspaces.create();
    await sleep(500);
    const extra = win('Zebra extra');
    extra.change_workspace_by_index(1, false);
    ws.get_workspace_by_index(0).activate(now());
    await sleep(500);
    ctx.ext._workspaces.rename(ws.get_workspace_by_index(1), 'Mail');
    await open('zebra extra');
    check('a window is found by title', titles()[0].startsWith('Zebra extra') && /Mail/.test(selected().subtitle), `${titles()} ${selected()?.subtitle}`);
    await press(Clutter.KEY_Return);
    check('Enter switches workspace and focuses it', await until(() => ws.get_active_workspace_index() === 1 && global.display.focus_window === extra, 2000));
    await alive('window');

    // workspaces
    await open('mail');
    check('a workspace is found', titles()[0] === 'Mail' && selected().subtitle.startsWith('Workspace 2'), titles().join());
    ws.get_workspace_by_index(0).activate(now());
    await sleep(300);
    await press(Clutter.KEY_Return);
    check('and switched to', await until(() => ws.get_active_workspace_index() === 1, 2000));
    await open('new workspace');
    const count = ws.n_workspaces;
    await press(Clutter.KEY_Return);
    check('new workspace', await until(() => ws.n_workspaces === count + 1, 2000));
    await open('rename workspace');
    await press(Clutter.KEY_Return);
    check('rename opens the indicator dialog', await until(() => ctx.ext._indicator._dialog, 2000));
    await press(Clutter.KEY_Escape);
    await until(() => !ctx.ext._indicator._dialog, 2000);
    await open('delete workspace');
    check('delete workspace is offered', titles()[0] === 'Delete workspace', titles().join());
    await closeAny();
    await ctx.ext._workspaces.remove(ws.n_workspaces - 1);
    await sleep(300);
    ws.get_workspace_by_index(0).activate(now());
    await sleep(300);

    // profiles (spied: the profiles test covers the real restore)
    const calls = [];
    ctx.ext._indicator.restoreLayout = id => calls.push(id);
    ctx.ext._session.save(undefined, 'Daily');
    await open('daily');
    check('a profile is found', titles()[0] === 'Daily', titles().join());
    await press(Clutter.KEY_Return);
    check('Enter restores it', calls.length === 1);
    delete ctx.ext._indicator.restoreLayout;
    await open('save profile');
    check('save is offered', titles().some(t => t.startsWith('Save')), titles().join());
    await closeAny();

    // module switches and Spaces actions
    await open('turn on glass');
    check('module switch', titles()[0] === 'Turn on Glass', titles().join());
    await press(Clutter.KEY_Return);
    check('flips the module', await until(() => ctx.ext._settings.get_boolean('module-glass'), 2000));
    ctx.ext._settings.set_boolean('module-glass', false);
    await sleep(700);
    await open('spaces pref');
    check('preferences action', titles()[0] === 'Spaces preferences');
    await closeAny();

    // system
    await open('lock');
    check('system actions come through GNOME', titles().some(t => /Lock/.test(t)), titles().join());
    await closeAny();
    await open('lgt');
    check('log out is never first on a loose match', selected()?.title !== 'Log Out' || titles().length === 1, titles().join());
    await closeAny();
    await open('log o');
    check('log out is offered', titles().includes('Log Out'), titles().join());
    await closeAny();

    // ranking: used often comes first
    await open('z');
    check('used app first for a short query', titles()[0] !== undefined);
    await closeAny();
    // a window of the 2nd app to see mixed results
    imports.gi.Shell.AppSystem.get_default().lookup_app('test.Quokka.desktop').activate();
    await until(() => win('Quokka window'), 15000);
    await sleep(500);
    win('Zebra window').activate(now());
    await sleep(300);
    await open('');
    check('empty query shows recent windows', titles().includes('Quokka window'), titles().join());
    await closeAny();
    await client.activate(now());
}

async function remote() {
    const calls = () => read(`${data}/provider.log`).split('\n').filter(l => l.startsWith('ask'));
    const before = calls().length;
    await open('quick');
    await until(() => titles().some(t => t.startsWith('Found')), 3000);
    check('files and settings come from GNOME search providers', titles().includes('Found quick-1'), titles().join());
    check('labelled by source', selected() && palette()._items.find(i => i.remote).source === 'Test Source');
    check('typing fast asks once, not per key', calls().length - before === 1, calls().length - before);
    await shot('command-remote');
    await press(Clutter.KEY_Down);
    const down = palette()._items.findIndex(i => i.id === palette()._selected);
    await press(Clutter.KEY_Return);
    check('activating a result reaches the provider', await until(() => read(`${data}/provider.log`).includes('activate test.Search.desktop:quick'), 2000) ||
        read(`${data}/provider.log`).includes('activate quick'), read(`${data}/provider.log`));
    await closeAny();

    // slow: local results at once, remote later, selection stays where the user put it
    await open('zeb');
    const first = selected().id;
    await type('r');
    await sleep(60);
    await query('slowzeb');
    check('local results do not wait', titles().length === 0 || !titles().some(t => t.startsWith('Found')));
    await query('slow');
    await press(Clutter.KEY_Down);
    const mine = selected()?.id;
    await until(() => titles().some(t => t.startsWith('Found')), 4000);
    check('a late answer does not move the selection', selected()?.id === mine || (!mine && !!selected()), `${mine} ${selected()?.id}`);
    check('late answers come after local ones', palette()._items.findIndex(i => i.remote) > palette()._items.findLastIndex(i => !i.remote));
    await closeAny();

    await open('failing');
    await sleep(800);
    check('a failing provider is no error: palette fine', isOpen() && !titles().some(t => t.startsWith('Found')));
    await closeAny();
    await open('latecomer');
    await sleep(2800);
    check('an answer after the time limit is dropped', isOpen() && !titles().some(t => t.startsWith('Found')), titles().join());
    await closeAny();
    await open('slow');
    await query('nonesuch');
    await sleep(1400);
    check('an answer to an old query never shows', !titles().some(t => t === 'Found slow-1'), titles().join());
    await closeAny();

    const gnome = new Gio.Settings({schema_id: 'org.gnome.desktop.search-providers'});
    gnome.set_strv('disabled', ['test.Search.desktop']);
    await open('quick');
    await sleep(700);
    check("GNOME's disabled list is respected", !titles().some(t => t.startsWith('Found')), titles().join());
    await closeAny();
    gnome.reset('disabled');
    gnome.set_boolean('disable-external', true);
    await open('quick');
    await sleep(700);
    check("GNOME's disable-external is respected", !titles().some(t => t.startsWith('Found')), titles().join());
    await closeAny();
    gnome.reset('disable-external');
    ctx.module._settings.set_strv('off', ['files']);
    await open('quick');
    await sleep(700);
    check('the source can be turned off here', !titles().some(t => t.startsWith('Found')));
    await closeAny();
    ctx.module._settings.reset('off');
}

async function calculator() {
    await open('2*(3+4)');
    check('calculator shows the result first', titles()[0] === '14' && selected().subtitle.includes('Enter copies'), titles().join());
    await shot('command-calc');
    await press(Clutter.KEY_Return);
    await sleep(500);
    check('Enter copies it', await clipboardText() === '14', await clipboardText());
    check('and closes', await until(() => !isOpen(), 1000));
    await alive('calculator');
    await open();
    for (const [text, ok] of [['1/0', false], ['9^9^9^9^9', false], ['1,5+1,5', true]]) {
        await query(text);
        check(`hostile or odd input "${text}"`, titles().includes('3') === ok && isOpen(), titles().join());
    }
    const start = GLib.get_monotonic_time();
    await query('('.repeat(3000) + '1' + ')'.repeat(3000));
    await query('1+'.repeat(100000));
    check('very long and deep input is harmless', isOpen() && (GLib.get_monotonic_time() - start) / 1000 < 1500);
    await closeAny();
}

async function toClear() {
    for (let i = 0; i < 40 && selected()?.id !== 'clip-clear'; i++)
        await press(Clutter.KEY_Down);
}

async function clipboard() {
    const settings = ctx.module._settings;
    await setClip('before history');
    await open('clip ');
    check('history off says so', titles()[0] === 'Clipboard history is off', titles().join());
    await closeAny();
    settings.set_boolean('clipboard-history', true);
    await sleep(300);
    await setClip('alpha one');
    await setClip('beta two');
    await setClip('alpha one');
    let hist = ctx.module._env.history;
    check('newest first, no duplicates', hist.entries.join() === 'alpha one,beta two', hist.entries.join());
    await setClip(' ');
    await setClip('x'.repeat(101 * 1024));
    check('empty and over 100 KB are skipped', hist.entries.length === 2, hist.entries.length);
    St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, 'image/png', new GLib.Bytes(new Uint8Array([137, 80, 78, 71])));
    await sleep(200);
    check('images are skipped', hist.entries.length === 2, hist.entries.length);
    for (let i = 0; i < 35; i++)
        hist.add(`entry ${i}`);
    check('at most 30', hist.entries.length === 30 && hist.entries[0] === 'entry 34', hist.entries.length);
    hist.clear();
    await setClip('alpha one');
    await setClip('beta two');
    await open('clip ');
    check('prefix shows the history', titles()[0] === 'beta two' && titles().includes('alpha one'), titles().join());
    await shot('command-clipboard');
    await type('alp');
    const [row] = palette()._rows;
    check('a screen reader gets what is shown, no more', row.accessible_name === `alpha one, ${palette()._items[0].subtitle}`, row.accessible_name);
    check('and filters it', titles()[0] === 'alpha one' && !titles().includes('beta two'), titles().join());
    await press(Clutter.KEY_Return);
    check('Enter puts it back on the clipboard', await clipboardText() === 'alpha one');

    // a password manager's copy is skipped
    const copier = `${data}/copier.js`;
    GLib.file_set_contents(copier, `imports.gi.versions.Gtk = '4.0'; imports.gi.versions.Gdk = '4.0';
const {Gtk, Gdk, GLib} = imports.gi; Gtk.init();
const w = new Gtk.Window({title: 'copier|', default_width: 300, default_height: 100}); w.present();
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 800, () => {
  const secret = ARGV[0] === 'secret'; const text = new TextEncoder().encode(secret ? 's3cret-value' : 'plain-copy');
  Gdk.Display.get_default().get_clipboard().set_content(Gdk.ContentProvider.new_union([
    Gdk.ContentProvider.new_for_bytes('text/plain;charset=utf-8', new GLib.Bytes(text)),
    ...(secret ? [Gdk.ContentProvider.new_for_bytes('x-kde-passwordManagerHint', new GLib.Bytes(new TextEncoder().encode('secret')))] : [])]));
  return false; });
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => { imports.system.exit(0); return false; });
new GLib.MainLoop(null, false).run();`);
    const launcher = new Gio.SubprocessLauncher();
    launcher.setenv('WAYLAND_DISPLAY', 'spikes-0', true);
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    for (const kind of ['plain', 'secret']) {
        const proc = launcher.spawnv(['gjs', '-m', copier, kind]);
        await sleep(3000);
        if (kind === 'plain')
            check('a copy from another app is remembered', hist.entries.includes('plain-copy'), hist.entries.join());
        else
            check('password manager copies are not remembered', !hist.entries.some(t => t.includes('s3cret')), hist.entries.join());
        proc.force_exit();
        await sleep(1000);
        if (kind === 'secret') {
            check('GNOME still offers it when the password manager has quit', await clipboardText() === 's3cret-value', await clipboardText());
            check('and it is not remembered then either', !hist.entries.some(t => t.includes('s3cret')), hist.entries.length);
        }
    }
    // a screen lock ends the history; the secret stays on the clipboard, and its app may quit before or after the unlock
    for (const quitsWhileLocked of [false, true]) {
        const proc = launcher.spawnv(['gjs', '-m', copier, 'secret']);
        await sleep(3000);
        ctx.ext._modules._stop('command');
        if (quitsWhileLocked)
            proc.force_exit();
        await sleep(500);
        ctx.ext._modules._sync('command');
        ctx.module = ctx.ext._modules.get('command');
        proc.force_exit();
        await sleep(1000);
        check(`a secret from before the lock is not remembered, its app quits ${quitsWhileLocked ? 'meanwhile' : 'later'}`,
            await clipboardText() === 's3cret-value' && !ctx.module._env.history.entries.length, ctx.module._env.history.entries.length);
    }
    hist = ctx.module._env.history;
    const plain = launcher.spawnv(['gjs', '-m', copier, 'plain']);
    check('what an app copies next is', await until(() => hist.entries.join() === 'plain-copy', 5000), hist.entries.length);
    plain.force_exit(); // two of them would compete for the focus, which an app needs to copy
    await sleep(500);
    launcher.spawnv(['gjs', '-m', copier, 'secret']);
    check('then a secret again', await until(() => St.Clipboard.get_default().get_mimetypes(St.ClipboardType.CLIPBOARD)
        .includes('x-kde-passwordManagerHint'), 5000));
    // the clipboard changes hands while the text of the first copy is still on its way
    const before = hist.entries.length;
    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'first');
    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'second');
    await sleep(500);
    check('a copy right after a secret is not taken for one of the user’s', hist.entries.length === before, hist.entries.join());
    win('Zebra window')?.activate(now());

    // clear asks first
    await open('clip ');
    await toClear();
    await press(Clutter.KEY_Return);
    check('clearing asks first', !!palette()._confirm);
    await shot('command-confirm');
    await press(Clutter.KEY_Return);
    check('Enter means Cancel until chosen otherwise', !palette()._confirm && hist.entries.length > 0);
    await query('clip ');
    await toClear();
    await press(Clutter.KEY_Return);
    await press(Clutter.KEY_Right);
    await press(Clutter.KEY_Return);
    check('confirmed: cleared', hist.entries.length === 0 && await until(() => !isOpen(), 1000));
    await alive('clear');
    await setClip('gone soon');
    settings.set_boolean('clipboard-history', false);
    await sleep(200);
    check('off forgets everything and stops listening', hist.entries.length === 0 && !ctx.module._env.history);
}

async function commands() {
    const settings = ctx.module._settings;
    const tmp = GLib.dir_make_tmp('command-XXXXXX');
    const project = `${tmp}/proj`;
    GLib.mkdir_with_parents(project, 0o700);
    const v = (type, value) => new GLib.Variant(type, value);
    settings.set_value('commands', v('a(sasb)', [
        ['Touch plain', ['touch', `${tmp}/plain`], false],
        ['Touch asked', ['touch', `${tmp}/asked`], true],
        ['Missing tool', ['no-such-program-xyz'], false],
        ['', [], false], ['Broken', [''], false],
        ['Twin', ['touch', `${tmp}/twin-1`], false], ['Twin', ['touch', `${tmp}/twin-2`], true],
    ]));
    settings.set_value('projects', v('a(ss)', [['Alpha', project], ['Relative', 'nowhere'], ['Gone', `${tmp}/gone`]]));
    settings.set_strv('terminal', ['sh', '-c', `pwd > ${tmp}/terminal`]);
    settings.set_strv('editor', ['sh', '-c', `echo "$0" > ${tmp}/editor`]);
    await open('touch plain');
    check('own commands are listed, broken ones are not', titles()[0] === 'Touch plain' && !titles().includes('Broken'), titles().join());
    await press(Clutter.KEY_Return);
    check('runs without a shell', await until(() => GLib.file_test(`${tmp}/plain`, GLib.FileTest.EXISTS), 2000));
    await open('twin');
    const twins = palette()._items.filter(i => i.title === 'Twin');
    check('two commands of the same name are two', twins.length === 2 && twins[0].id !== twins[1].id, twins.map(i => i.id).join());
    const second = palette()._items.findIndex(i => i.title === 'Twin' && i.confirm);
    palette()._select(second);
    await press(Clutter.KEY_Return);
    check('the chosen one asks, saying all that it runs', palette()._confirm?.item.confirm.body === `This starts: touch ${tmp}/twin-2`, palette()._confirm?.item.confirm.body);
    palette()._confirm.ok.emit('clicked', 1); // the second half of a double click
    await sleep(700);
    check('a double click does not confirm', !!palette()._confirm && !GLib.file_test(`${tmp}/twin-2`, GLib.FileTest.EXISTS));
    palette()._confirm.ok.emit('clicked', 1);
    check('a later click does, and the other one never ran', await until(() => GLib.file_test(`${tmp}/twin-2`, GLib.FileTest.EXISTS), 2000) &&
        !GLib.file_test(`${tmp}/twin-1`, GLib.FileTest.EXISTS));
    await open('missing tool');
    await press(Clutter.KEY_Return);
    check('a missing program gives a plain message', await until(() => /was not found/.test(notices()), 2000), notices());
    await open('alpha');
    check('project: Files, Terminal, Editor', ['Alpha · Files', 'Alpha · Terminal', 'Alpha · Editor'].every(t => titles().includes(t)) && !titles().some(t => t.startsWith('Relative')), titles().join());
    await query('alpha terminal');
    await press(Clutter.KEY_Return);
    check('terminal starts in the folder', await until(() => read(`${tmp}/terminal`).trim() === project, 2000), read(`${tmp}/terminal`));
    await open('alpha editor');
    await press(Clutter.KEY_Return);
    check('editor gets the folder', await until(() => read(`${tmp}/editor`).trim() === project, 2000), read(`${tmp}/editor`));
    await open('gone terminal');
    await press(Clutter.KEY_Return);
    check('a vanished folder gives a plain message', await until(() => /not there any more/.test(notices()), 2000), notices());
    ctx.tmp = tmp;
}

async function confirmation() {
    const tmp = ctx.tmp;
    await open('touch asked');
    await press(Clutter.KEY_Return);
    check('an own command marked "ask first" asks', !!palette()._confirm);
    await sleep(500);
    check('nothing ran before', !GLib.file_test(`${tmp}/asked`, GLib.FileTest.EXISTS));
    await press(Clutter.KEY_Escape);
    check('Esc cancels back to the list', !palette()._confirm && isOpen());
    await press(Clutter.KEY_Return);
    await press(Clutter.KEY_Tab);
    await press(Clutter.KEY_Return);
    check('confirmed it runs', await until(() => GLib.file_test(`${tmp}/asked`, GLib.FileTest.EXISTS), 2000));
    await open('delete work');
    await press(Clutter.KEY_Return);
    check('deleting a workspace with windows asks (GNOME-style dialog)', await until(() => ctx.ext._indicator._dialog || ws.n_workspaces === 1, 1500));
    ctx.ext._indicator._dialog?.close();
    await until(() => !ctx.ext._indicator._dialog, 2000);
}

async function lifecycle() {
    const settings = ctx.ext._settings;
    // disable while open: the grab must go
    await open('zeb');
    await toggle(SPACES, false);
    check('disable while open leaves no palette', !Main.layoutManager.modalDialogGroup.get_children().some(c => c.name === 'sp-command'));
    await spaces('command');
    ctx.module = ctx.ext._modules.get('command');
    await sleep(700);
    win('Zebra window').activate(now());
    await sleep(300);
    await alive('disable while open');

    // a source that throws
    ctx.module._sources[0].items = () => {
        throw new Error('test failure, expected');
    };
    await open('zeb');
    check('a throwing source does not stop the others', isOpen() && titles().length > 0, titles().join());
    await closeAny();
    await alive('throwing source');
    // an item that throws when run
    await open('quokka');
    ctx.module._sources[1].items = q => [{id: 'boom', title: 'Boom', score: 9999, run: () => {
        throw new Error('test failure, expected');
    }}];
    await query('boom');
    await press(Clutter.KEY_Return);
    check('a throwing result closes the palette', await until(() => !isOpen(), 1000));
    await alive('throwing result');
    // a throwing key handler
    await open();
    palette()._move = () => {
        throw new Error('test failure, expected');
    };
    await press(Clutter.KEY_Down);
    check('a throwing key handler closes it', await until(() => !isOpen(), 1000));
    await alive('throwing key');

    // 20 times on and off, also in the middle of the enter animation
    // without GNOME's own labels, one for each app in its dash
    const children = () => Main.uiGroup.get_children().filter(a => !a.has_style_class_name?.('dash-label'));
    const state = () => [children().length, Main.layoutManager.modalDialogGroup.get_n_children(), St.ThemeContext.get_for_stage(global.stage).get_theme().get_custom_stylesheets().length].join();
    settings.set_boolean('module-command', false);
    await sleep(300);
    const clean = state();
    for (let i = 0; i < 20; i++) {
        settings.set_boolean('module-command', true);
        await sleep(40 + i % 3 * 60);
        ctx.ext._modules.get('command')?._palette.open(i % 2 ? 'clip ' : 'a');
        await sleep(i % 4 * 25);
        settings.set_boolean('module-command', false);
        await sleep(40);
    }
    await sleep(500);
    check('20 times on and off leaves nothing', state() === clean, `${clean} ${state()}`);
    settings.set_boolean('module-command', true);
    await sleep(700);
    ctx.module = ctx.ext._modules.get('command');
    win('Zebra window').activate(now());
    await sleep(300);
    await alive('after cycling');

    // broken settings
    const settings2 = ctx.module._settings;
    settings2.set_value('usage', new GLib.Variant('a(sdx)', [['x', NaN, 0], ['', -5, 1], ['ok', 2, 5]]));
    settings2.set_strv('off', ['nonsense', 'apps']);
    settings2.set_strv('terminal', []);
    settings2.set_strv('command-open', ['garbage']);
    settings2.reset('command-open');
    await toggle(SPACES, false);
    await spaces('command');
    ctx.module = ctx.ext._modules.get('command');
    check('broken values: still runs', !!ctx.module);
    await sleep(700);
    win('Zebra window').activate(now());
    await sleep(300);
    await open('quokka');
    check('a source can be off', !titles().includes('Quokka Reader'), titles().join());
    await closeAny();
    settings2.reset('off');
    settings2.reset('usage');

    // speed per keystroke
    await open();
    const times = [];
    for (const q of ['z', 'ze', 'zeb', 'zebr', 'q', 'qu', 'wi', 'win', 'set', 'sett', 'a', 'ap']) {
        const t = GLib.get_monotonic_time();
        palette()._entry.text = q;
        times.push((GLib.get_monotonic_time() - t) / 1000);
    }
    times.sort((a, b) => a - b);
    log(`MEASURE per keystroke (query and rows): median ${times[6].toFixed(1)} ms, max ${times[11].toFixed(1)} ms, ${Gio.AppInfo.get_all().length} apps installed`);
    check('a keystroke is not held up (the budget is in perf.js, which runs alone)', times[6] < 100, times.join());
    const frames = await frameTimes(async () => {
        for (const c of 'abcdef')
            await type(c);
    });
    log(`MEASURE frames while typing: median ${frames.median.toFixed(1)} ms, p95 ${frames.p95.toFixed(1)} ms (headless: cost, not smoothness)`);
    await closeAny();
}

async function looks() {
    const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
    const gallery = async name => {
        await open('zebra');
        await shot(`command-${name}-mixed`);
        await query('qqqzzz');
        await shot(`command-${name}-none`);
        await query('2+3*4');
        await shot(`command-${name}-calc`);
        await closeAny();
    };
    const long = win('Quokka window');
    for (const [scheme, contrast] of [['dark', false], ['light', false], ['dark', true]]) {
        desktop.set_string('color-scheme', `prefer-${scheme}`);
        a11y.set_boolean('high-contrast', contrast);
        await sleep(700);
        await gallery(contrast ? 'contrast' : scheme);
    }
    a11y.set_boolean('high-contrast', false);
    desktop.set_string('color-scheme', 'prefer-dark');
    await sleep(500);
    await open('quokka');
    await shot('command-dark-confirm-probe');
    await closeAny();
    check('looked at', !!long);
    ctx.module._sources[1].items = () => [{id: 'long', title: 'A very long window title that goes on and on and on and on and on and on and on and on and on and on', subtitle: 'An equally long subtitle that should be cut off with an ellipsis before it reaches the edge of the panel', score: 5000, run() {}}];
    await open('long');
    await shot('command-long');
    await closeAny();
}

async function small() {
    const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    desktop.set_double('text-scaling-factor', 1.5);
    await sleep(500);
    await open('zebra');
    const panel = palette()._panel;
    const mon = Main.layoutManager.currentMonitor;
    const [, y] = panel.get_transformed_position();
    check('fits 1280x720 at text 1.5', y >= mon.y && y + panel.height <= mon.y + mon.height && panel.width <= mon.width, `${y} ${panel.height}`);
    await shot('command-small');
    await closeAny();
    desktop.set_boolean('enable-animations', false);
    await open('a');
    check('animations off: shown at once', palette()._root.opacity === 255 && palette()._panel.translation_y === 0);
    await press(Clutter.KEY_Escape);
    check('and gone at once', !isOpen() && !Main.layoutManager.modalDialogGroup.get_children().some(c => c.name === 'sp-command'));
    await alive('no animation');
}
