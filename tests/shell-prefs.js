// Inside the headless Shell: record a shortcut in the real preferences window, then use it.
import Clutter from 'gi://Clutter';

export async function run({Main, Shell, Gio, GLib, sleep, log, windows}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    const until = async (test, ms = 20000) => {
        for (let t = 0; t < ms && !test(); t += 100)
            await sleep(100);
        return test();
    };
    const shot = async name => {
        const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/${name}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Promise(r => new Shell.Screenshot()
            .screenshot(false, stream, (s, res) => (s.screenshot_finish(res), r())));
        stream.close(null);
    };
    await until(() => Main.extensionManager.lookup(uuid));
    Main.extensionManager.enableExtension(uuid);
    await until(() => Main.extensionManager.lookup(uuid).state === 1);
    const settings = Main.extensionManager.lookup(uuid).stateObj.getSettings();
    const binding = key => settings.get_strv(key).join();
    Main.overview.hide();

    // the preferences service is started over D-Bus and must be told where the test display is
    Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
        Gio.SubprocessFlags.NONE).wait(null);
    Main.extensionManager.openExtensionPrefs(uuid, '', {});
    check('preferences window opens', await until(() => windows().length === 1));
    await sleep(2500);

    const seat = Clutter.get_default_backend().get_default_seat();
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const press = async (...keys) => {
        for (const k of keys)
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
        for (const k of [...keys].reverse())
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
        await sleep(900);
    };
    // rows are located relative to the window, measured from m8-prefs.png
    const click = async dy => {
        const r = windows()[0].get_frame_rect();
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), r.x + 150, r.y + dy);
        await sleep(200);
        for (const state of [Clutter.ButtonState.PRESSED, Clutter.ButtonState.RELEASED]) {
            pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, state);
            await sleep(100);
        }
        await sleep(1500);
    };
    const ROW = [300, 55]; // first shortcut row, row height
    const record = async (row, ...keys) => {
        await click(ROW[0] + row * ROW[1]);
        await press(...keys);
    };
    const {KEY_Super_L: SUPER, KEY_Control_L: CTRL, KEY_Shift_L: SHIFT} = Clutter;
    await shot('m8-prefs');

    await click(ROW[0]);
    await shot('m8-record');
    await press(SUPER, CTRL, Clutter.KEY_n);
    check('shortcut recorded', binding('new-workspace') === '<Control><Super>n', binding('new-workspace'));
    await record(1, SHIFT, CTRL, Clutter.KEY_1);
    check('with Shift, the unshifted key is stored', binding('rename-workspace') === '<Shift><Control>1',
        binding('rename-workspace'));
    await record(1, Clutter.KEY_BackSpace);
    check('Backspace removes it', binding('rename-workspace') === '', binding('rename-workspace'));
    await record(2, Clutter.KEY_x);
    check('a plain letter is not accepted', binding('delete-workspace') === '', binding('delete-workspace'));
    await press(Clutter.KEY_Escape);
    const before = wm.get_active_workspace_index();
    await record(2, SUPER, Clutter.KEY_Page_Down);
    check('a taken combination goes to GNOME, not to the recorder',
        binding('delete-workspace') === '' && wm.get_active_workspace_index() === before + 1,
        `${binding('delete-workspace')} ${before} ${wm.get_active_workspace_index()}`);
    await press(SUPER, Clutter.KEY_Page_Up);
    await press(Clutter.KEY_Escape);
    await shot('m8-prefs-set');

    windows()[0].delete(global.get_current_time());
    await until(() => !windows().length);
    const count = wm.n_workspaces;
    await press(SUPER, CTRL, Clutter.KEY_n);
    check('the recorded shortcut creates a workspace', wm.n_workspaces === count + 1, `${count} ${wm.n_workspaces}`);
}
