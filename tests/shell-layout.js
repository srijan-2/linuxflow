// Inside the headless Shell with stand-in apps. First run: save a layout. Second run (same HOME, smaller
// screen, stands in for a reboot): restore it.
export async function run({Main, Meta, Shell, Gio, GLib, sleep, log}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    const data = GLib.get_user_data_dir();
    const launches = `${data}/launches`;
    const read = path => GLib.file_test(path, GLib.FileTest.EXISTS)
        ? new TextDecoder().decode(GLib.file_get_contents(path)[1]) : '';
    const launched = id => read(launches).split('\n').filter(l => l === id).length;
    const windows = () => global.display.list_all_windows();
    const win = title => windows().find(w => w.title === title);
    const until = async (test, ms = 15000) => {
        for (let t = 0; t < ms && !test(); t += 100)
            await sleep(100);
        return test();
    };

    // stand-in apps: a .desktop file each, and a GTK program with the matching application id
    const first = !GLib.file_test(`${data}/spaces/profiles`, GLib.FileTest.EXISTS);
    if (first) {
        GLib.mkdir_with_parents(`${data}/applications`, 0o700);
        GLib.file_set_contents(`${data}/app.js`, `imports.gi.versions.Gtk = '4.0';
const {Gtk, Gio, GLib} = imports.gi;
const [id, ...titles] = ARGV;
const app = new Gtk.Application({application_id: id, flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('startup', () => {
    const stream = Gio.File.new_for_path('${launches}').append_to(Gio.FileCreateFlags.NONE, null);
    stream.write(id + '\\n', null);
    stream.close(null);
});
app.connect('activate', () => {
    app.hold();
    for (const title of titles)
        new Gtk.ApplicationWindow({application: app, title, default_width: 500, default_height: 300}).present();
});
app.run([]);`);
        for (const [id, titles] of [['test.One', ['one']], ['test.Multi', ['m1', 'm2']], ['test.Max', ['max']],
            ['test.Min', ['min']], ['test.Gone', ['gone']], ['test.Mute', ['mute']]]) {
            GLib.file_set_contents(`${data}/applications/${id}.desktop`, `[Desktop Entry]
Type=Application
Name=${id.slice(5)}
Exec=env WAYLAND_DISPLAY=spikes-0 GDK_BACKEND=wayland gjs ${data}/app.js ${id} ${titles.join(' ')}
`);
        }
    }

    await until(() => Main.extensionManager.lookup(uuid));
    Main.extensionManager.enableExtension(uuid);
    await until(() => Main.extensionManager.lookup(uuid).state === 1);
    const ext = Main.extensionManager.lookup(uuid).stateObj;
    const system = Shell.AppSystem.get_default();
    const start = id => system.lookup_app(id).launch(global.get_current_time(), -1, Shell.AppLaunchGpu.APP_PREF);
    const state = w => [w.get_workspace().index(), w.get_maximized(), w.minimized].join();
    const fraction = w => {
        const a = w.get_work_area_current_monitor(), r = w.get_frame_rect();
        return [(r.x - a.x) / a.width, (r.y - a.y) / a.height, r.width / a.width, r.height / a.height];
    };
    const statuses = () => Object.fromEntries(ext._session.entries.map(e => [`${e.app}/${e.workspace}`, e.status]));
    const summary = () => JSON.stringify(ext._session.entries.map(e => [e.app, e.workspace, e.status, e.detail]));
    await until(() => system.lookup_app('test.Mute.desktop'));

    if (first) {
        check('nothing to restore yet', !ext._session.current && ext._session.restore() === false);
        while (wm.n_workspaces < 4)
            wm.append_new_workspace(false, global.get_current_time());
        ['Code', 'Web', 'Music', 'Extra'].forEach((n, i) => ext._workspaces.rename(wm.get_workspace_by_index(i), n));
        const titles = ['one', 'm1', 'm2', 'max', 'min', 'gone', 'mute'];
        ['test.One', 'test.Multi', 'test.Max', 'test.Min', 'test.Gone', 'test.Mute']
            .forEach(id => start(`${id}.desktop`));
        check('stand-in apps start', await until(() => titles.every(t => win(t)?.get_frame_rect().width)), windows().map(w => w.title)); // and are drawn
        await sleep(1000);
        const place = (title, index, x, y, w, h) => {
            win(title).change_workspace_by_index(index, false);
            win(title).move_resize_frame(true, x, y, w, h);
        };
        place('one', 1, 960, 32, 960, 1048);
        place('m1', 0, 0, 32, 960, 524);
        place('m2', 2, 480, 300, 800, 500);
        place('max', 1, 100, 100, 700, 500);
        place('min', 2, 200, 200, 600, 400);
        place('gone', 3, 200, 200, 600, 400);
        place('mute', 3, 300, 300, 600, 400);
        await sleep(500);
        win('max').maximize(Meta.MaximizeFlags.BOTH);
        win('min').minimize();
        await sleep(1000);
        const result = ext._session.save();
        check('save records every window', result.windows === 7 && result.unknown === 0, JSON.stringify(result));
        const info = Gio.File.new_for_path(ext._session._store.path(ext._session.current)).query_info('unix::mode', 0, null);
        check('file is private', (info.get_attribute_uint32('unix::mode') & 0o777) === 0o600);
        GLib.file_set_contents(`${data}/expected`,
            JSON.stringify(['one', 'm1', 'm2', 'max', 'min'].map(t => [t, state(win(t)), fraction(win(t))])));

        // dialog before overwriting
        ext._indicator.saveLayout();
        check('saving again asks first', !!ext._indicator._dialog);
        ext._indicator._dialog?.destroy();

        // a second restore with everything open: nothing is started again
        win('one').change_workspace_by_index(3, false);
        const before = read(launches);
        ext._session.restore();
        await until(() => !ext._session.running);
        await sleep(300);
        check('open windows are moved back, nothing relaunched',
            read(launches) === before && win('one').get_workspace().index() === 1 &&
            ext._session.entries.every(e => e.status === 'exact'), summary());
        // open with fewer windows than saved: reported, not asked for more
        win('m2').delete(global.get_current_time());
        await until(() => !win('m2'));
        ext._session.restore();
        await until(() => !ext._session.running);
        await sleep(300);
        check('running app with a window missing is not relaunched', read(launches) === before &&
            ext._session.entries.filter(e => e.detail === 'the app is open with fewer windows').length === 1, summary());
        for (const w of windows())
            w.delete(global.get_current_time());
        await until(() => !windows().length);
        return;
    }

    check('a new login has no windows', !windows().length);
    // Gone is uninstalled; Mute no longer shows a window
    GLib.unlink(`${data}/applications/test.Gone.desktop`);
    GLib.file_set_contents(`${data}/applications/test.Mute.desktop`, `[Desktop Entry]
Type=Application
Name=Mute
Exec=sleep 60
`);
    await until(() => !system.lookup_app('test.Gone.desktop'));
    await sleep(1000);
    // one workspace is renamed and moved, one is deleted
    ext._workspaces.move(1, 0);
    ext._workspaces.remove(3);
    GLib.unlink(launches);
    ext._session._timeout = 8000;
    check('restore starts', ext._session.restore() === true && ext._session.running);
    check('report box is up with Stop', ext._report._button.label === 'Stop', ext._report._button.label);
    check('menu offers Stop', ext._indicator.menu._getMenuItems().some(i => i.label?.text === 'Stop restoring'));
    check('a second restore is refused while running', ext._session.restore() === false);
    const focus = global.display.focus_window;
    await until(() => !ext._session.running, 20000);
    await sleep(500);

    check('each app started once', ['test.One', 'test.Multi', 'test.Max', 'test.Min'].every(id => launched(id) === 1),
        read(launches));
    check('the deleted workspace is back with its name', wm.n_workspaces === 4 &&
        [0, 1, 2, 3].map(i => ext._workspaces.name(i)).join() === 'Web,Code,Music,Extra',
        [0, 1, 2, 3].map(i => ext._workspaces.name(i)).join());
    const expected = JSON.parse(read(`${data}/expected`));
    const moved = {0: 1, 1: 0};
    for (const [title, was, rect] of expected) {
        const w = win(title);
        const [index, ...rest] = was.split(',');
        const want = [moved[index] ?? index, ...rest].join();
        const near = fraction(w).every((v, i) => Math.abs(v - rect[i]) < 0.02);
        check(`${title}: workspace, state and place`, w && state(w) === want && (rest[0] !== '0' || near),
            w && `${state(w)} want ${want}; ${fraction(w)} want ${rect}; ${summary()}`);
    }
    const s = statuses();
    check('report: restored ones are exact or say why not',
        ext._session.entries.filter(e => !['Gone', 'Mute'].includes(e.app))
            .every(e => e.status === 'exact' || e.status === 'partial'), summary());
    check('report: missing app and silent app failed, others unaffected',
        s['Gone/Extra'] === 'failed' && s['Mute/Extra'] === 'failed', summary());
    check('report box offers Dismiss', ext._report._button.label === 'Dismiss');
    await new Promise(async resolve => {
        const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/m6-report.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        new Shell.Screenshot().screenshot(false, stream, (o, res) => {
            o.screenshot_finish(res);
            stream.close(null);
            resolve();
        });
    });
    log('note: summary', summary());

    // Stop
    for (const w of windows())
        w.delete(global.get_current_time());
    await until(() => !windows().length);
    ext._session._timeout = 30000;
    ext._session.restore();
    // a real click on the box's Stop button
    const Clutter = (await import('gi://Clutter')).default;
    const pointer = Clutter.get_default_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    Main.overview.hide();
    await sleep(800);
    const button = ext._report._button;
    const [x, y] = button.get_transformed_position();
    const [w, h] = button.get_transformed_size();
    pointer.notify_absolute_motion(GLib.get_monotonic_time(), x + w / 2, y + h / 2);
    await sleep(100);
    for (const pressed of [Clutter.ButtonState.PRESSED, Clutter.ButtonState.RELEASED]) {
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, pressed);
        await sleep(100);
    }
    check('clicking Stop halts, rest marked stopped', !ext._session.running && ext._session._timers.size === 0 &&
        ext._session.entries.some(e => e.status === 'stopped'), summary());
    await sleep(3000);

    // disable during a restore
    for (const w of windows())
        w.delete(global.get_current_time());
    await until(() => !windows().length);
    ext._session.restore();
    const session = ext._session;
    Main.extensionManager.disableExtension(uuid);
    await sleep(500);
    check('disable during restore: stopped, box gone', !session.running && !session._timers.size &&
        !Main.uiGroup.get_children().some(c => c.style_class?.includes('spaces-restore')));
    await sleep(3000);
    for (const w of windows())
        w.delete(global.get_current_time());

    // damaged file
    Main.extensionManager.enableExtension(uuid);
    await until(() => Main.extensionManager.lookup(uuid).state === 1);
    const fresh = Main.extensionManager.lookup(uuid).stateObj._session;
    const path = fresh._store.path(fresh.current);
    GLib.file_set_contents(path, '{broken');
    check('damaged layout: set aside, nothing restored', fresh.restore() === false && !fresh.current &&
        read(`${path}.bak`) === '{broken');
}
