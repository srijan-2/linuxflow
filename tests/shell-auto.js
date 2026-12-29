// Inside the headless Shell, run repeatedly with one HOME and runtime directory. Each run is a new Shell
// process, standing in for a login. Run 0 saves a layout; runs 1-5 have auto restore on; run 6 has it off.
export async function run({Main, Meta, Shell, Gio, GLib, sleep, log, openWindow}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const data = GLib.get_user_data_dir();
    const read = path => GLib.file_test(path, GLib.FileTest.EXISTS)
        ? new TextDecoder().decode(GLib.file_get_contents(path)[1]) : '';
    const number = Number(read(`${data}/logins`) || 0);
    GLib.file_set_contents(`${data}/logins`, `${number + 1}`);
    const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', `[login ${number}] ${name}`, ok ? '' : got);
    const launches = `${data}/launches`;
    const launched = id => read(launches).split('\n').filter(l => l === id).length;
    const windows = () => global.display.list_all_windows();
    const until = async (test, ms = 20000) => {
        for (let t = 0; t < ms && !test(); t += 100)
            await sleep(100);
        return test();
    };
    const apps = ['test.Early', 'test.Later'];

    if (number === 0) {
        GLib.mkdir_with_parents(`${data}/applications`, 0o700);
        GLib.file_set_contents(`${data}/app.js`, `imports.gi.versions.Gtk = '4.0';
const {Gtk, Gio} = imports.gi;
const [id] = ARGV;
const app = new Gtk.Application({application_id: id, flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('startup', () => {
    const stream = Gio.File.new_for_path('${launches}').append_to(Gio.FileCreateFlags.NONE, null);
    stream.write(id + '\\n', null);
    stream.close(null);
});
app.connect('activate', () => new Gtk.ApplicationWindow({application: app, title: id}).present());
app.run([]);`);
        for (const id of apps) {
            GLib.file_set_contents(`${data}/applications/${id}.desktop`, `[Desktop Entry]
Type=Application
Name=${id.slice(5)}
Exec=env WAYLAND_DISPLAY=spikes-0 GDK_BACKEND=wayland gjs ${data}/app.js ${id}
`);
        }
    }

    await until(() => Main.extensionManager.lookup(uuid));
    const enable = async () => {
        Main.extensionManager.enableExtension(uuid);
        await until(() => Main.extensionManager.lookup(uuid).state === 1);
        return Main.extensionManager.lookup(uuid).stateObj;
    };
    const disable = async () => {
        Main.extensionManager.disableExtension(uuid);
        await sleep(500);
    };
    const closeAll = async () => {
        for (const w of windows())
            w.delete(global.get_current_time());
        await until(() => !windows().length);
        GLib.unlink(launches);
    };
    const system = Shell.AppSystem.get_default();
    const start = id => system.lookup_app(`${id}.desktop`).launch(global.get_current_time(), -1,
        Shell.AppLaunchGpu.APP_PREF);
    await until(() => system.lookup_app('test.Later.desktop'));
    GLib.unlink(launches);

    let ext = await enable();
    const settings = ext.getSettings();

    if (number === 0) {
        check('off by default', !settings.get_boolean('auto-restore') && ext._session._timers.size === 0);
        while (wm.n_workspaces < 2)
            wm.append_new_workspace(false, global.get_current_time());
        apps.forEach(start);
        await until(() => windows().filter(w => w.get_frame_rect().width).length === 2); // drawn
        await sleep(1000);
        windows().find(w => w.title === 'test.Later').change_workspace_by_index(1, false);
        await sleep(500);
        const saved = ext._session.save();
        check('layout saved', saved.windows === 2, windows().map(w => `${w.title} ${w.get_frame_rect().width}`));
        // used last, but not the one for login
        windows().find(w => w.title === 'test.Later').delete(global.get_current_time());
        await until(() => windows().length === 1);
        ext._session.save(undefined, 'Another');

        // the preferences window, with the new switch
        await closeAll();
        // the preferences service is started over D-Bus and must be told where the test display is
        Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
            Gio.SubprocessFlags.NONE).wait(null);
        Main.extensionManager.openExtensionPrefs(uuid, '', {});
        const opened = await until(() => windows().length === 1);
        check('preferences window opens', opened);
        await sleep(2000);
        await new Promise(resolve => {
            const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/m7-prefs.png`)
                .replace(null, false, Gio.FileCreateFlags.NONE, null);
            new Shell.Screenshot().screenshot(false, stream, (o, res) => {
                o.screenshot_finish(res);
                stream.close(null);
                resolve();
            });
        });
        await closeAll();

        // turned on mid-session: nothing until the next login
        ext._session.setLogin(saved.id);
        check('login profile picked', settings.get_boolean('auto-restore') &&
            ext._session.profiles().map(p => `${p.name} ${p.login}`).join() === 'Another false,My layout true');
        await disable();
        ext = await enable();
        await sleep(12000);
        check('turning it on does not restore before the next login', !windows().length && !launched('test.Later'));
        Gio.Settings.sync();
        return;
    }

    if (number <= 5) {
        check('waits before starting', ext._session._timers.size === 1 && !ext._session.running && !windows().length);
        if (number === 2) { // the screen locks before it has begun
            await disable();
            ext = await enable();
            check('locked and unlocked meanwhile: still to come', ext._session._timers.size === 1 && !ext._session.running);
        }
        // one app autostarts by itself during the wait
        start('test.Early');
        await until(() => ext._session.running || ext._session.entries.length);
        await until(() => !ext._session.running);
        await sleep(1500);
        check('restored: each app exactly once', apps.every(id => launched(id) === 1) && windows().length === 2,
            `${read(launches)} ${windows().map(w => w.title)}`);
        check('on their workspaces', windows().every(w =>
            w.get_workspace().index() === (w.title === 'test.Later' ? 1 : 0)),
        windows().map(w => [w.title, w.get_workspace().index()]));

        // lock and unlock are disable and enable in the same Shell
        await closeAll();
        await disable();
        ext = await enable();
        await sleep(12000);
        check('unlock or re-enable never restores again', !windows().length && !launched('test.Early') &&
            !ext._session.running && !ext._session.entries.length);
        if (number === 5) {
            settings.set_boolean('auto-restore', false);
            Gio.Settings.sync();
        }
        return;
    }

    await sleep(12000);
    check('off again: nothing happens at login', !windows().length && !launched('test.Later') &&
        !ext._session.entries.length);

    // a lock during the wait drops the pending restore
    settings.set_boolean('auto-restore', true);
    GLib.unlink(`${GLib.get_user_runtime_dir()}/spaces-login`);
    await disable();
    ext = await enable();
    const session = ext._session;
    await disable();
    await sleep(12000);
    check('disabled during the wait: nothing starts', !session._timers.size && !windows().length);
    settings.set_boolean('auto-restore', false);
}
