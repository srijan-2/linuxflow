// SPDX-License-Identifier: GPL-2.0-or-later
// Shared helpers for tests/shell-*.js. They run inside the headless Shell.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export const SPACES = 'spaces@antimatter-labs';
export const OUT = GLib.getenv('OUT');
export const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (r(), false)));
export const log = (...a) => console.log('SPIKE', ...a);
export const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got: ${got}`);
export const env = name => (GLib.getenv(name) ?? '').split(',').filter(Boolean);

// true as soon as test() is, false after the time limit
export async function until(test, ms = 10000) {
    for (let t = 0; t < ms; t += 50) {
        if (test())
            return true;
        await sleep(50);
    }
    return !!test();
}

export async function toggle(uuid, on = true) {
    await until(() => Main.extensionManager.lookup(uuid));
    Main.extensionManager[on ? 'enableExtension' : 'disableExtension'](uuid);
    const ok = await until(() => (Main.extensionManager.lookup(uuid)?.state === 1) === on);
    check(`${uuid} ${on ? 'on' : 'off'}`, ok, Main.extensionManager.lookup(uuid)?.error);
    return Main.extensionManager.lookup(uuid)?.stateObj;
}

// Spaces with exactly the named optional modules on. Returns the extension object.
export async function spaces(...modules) {
    await until(() => Main.extensionManager.lookup(SPACES));
    const dir = Main.extensionManager.lookup(SPACES).dir.get_child('schemas').get_path();
    const source = Gio.SettingsSchemaSource.new_from_directory(dir, Gio.SettingsSchemaSource.get_default(), false);
    const schema = source.lookup('org.gnome.shell.extensions.spaces', false);
    const settings = new Gio.Settings({settings_schema: schema});
    for (const key of schema.list_keys().filter(k => k.startsWith('module-')))
        settings.set_boolean(key, modules.includes(key.slice('module-'.length)));
    Gio.Settings.sync();
    return toggle(SPACES);
}

// Our preferences in a window of their own; with the title of a module, only its page. Returns the process.
export function openPrefs(ext, module) {
    const client = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('prefs-client.js').get_path();
    return Gio.Subprocess.new(['env', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland',
        'GI_TYPELIB_PATH=/usr/lib/gnome-shell/girepository-1.0', 'LD_LIBRARY_PATH=/usr/lib/gnome-shell',
        'gjs', '-m', client, ext.path, ...module ? [module] : []], Gio.SubprocessFlags.NONE);
}

export async function shot(name) {
    const file = Gio.File.new_for_path(`${OUT}/${name}.png`);
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Promise(r => new Shell.Screenshot()
        .screenshot(false, stream, (s, res) => (s.screenshot_finish(res), r())));
    stream.close(null);
}

// Records what run() does in slow motion, so every step of an animation can be looked at.
// Leaves NAME.mp4 and a contact sheet NAME-sheet.png in OUT. This shows shape, not smoothness.
export async function film(name, run, {slow = 12, ms = 600} = {}) {
    const dir = GLib.dir_make_tmp('film-XXXXXX');
    const st = St.Settings.get();
    const before = st.slow_down_factor;
    st.slow_down_factor = slow;
    const shots = [];
    let n = 0;
    const result = run();
    const end = GLib.get_monotonic_time() + ms * slow * 1000;
    while (GLib.get_monotonic_time() < end) {
        const stream = Gio.File.new_for_path(`${dir}/${String(n++).padStart(4, '0')}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Promise(r => new Shell.Screenshot()
            .screenshot(false, stream, (s, res) => (s.screenshot_finish(res), r())));
        stream.close(null);
        shots.push(n);
    }
    await result;
    st.slow_down_factor = before;
    const ffmpeg = async (...args) => {
        const p = Gio.Subprocess.new(['ffmpeg', '-loglevel', 'error', '-y', ...args], Gio.SubprocessFlags.NONE);
        await new Promise(r => p.wait_async(null, r));
    };
    await ffmpeg('-framerate', '24', '-i', `${dir}/%04d.png`, '-pix_fmt', 'yuv420p', `${OUT}/${name}.mp4`);
    const step = Math.max(1, Math.floor(n / 12));
    await ffmpeg('-i', `${dir}/%04d.png`, '-vf', `select='not(mod(n\\,${step}))',scale=640:-1,tile=3x4`,
        '-frames:v', '1', `${OUT}/${name}-sheet.png`);
    Gio.Subprocess.new(['rm', '-rf', dir], Gio.SubprocessFlags.NONE);
    log(`film ${name}: ${n} pictures over ${ms} ms at 1/${slow} speed`);
}

// Time between painted frames, in ms, while run() goes on.
export async function frameTimes(run) {
    const times = [];
    const id = global.stage.connect('after-paint', () => times.push(GLib.get_monotonic_time() / 1000));
    await run();
    global.stage.disconnect(id);
    const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
    const at = q => gaps[Math.min(gaps.length - 1, Math.floor(q * gaps.length))] ?? NaN;
    return {frames: times.length, median: at(0.5), p95: at(0.95), max: at(1)};
}

const seat = () => Clutter.get_default_backend().get_default_seat();
let keyboard, mouse;

// press(Clutter.KEY_Super_L, Clutter.KEY_a): all down in order, then up in reverse
export async function press(...keys) {
    keyboard ??= seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    for (const k of keys)
        keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
    for (const k of [...keys].reverse())
        keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
    await sleep(100);
}

export async function type(text) {
    for (const c of text)
        await press(Clutter.unicode_to_keysym(c.codePointAt(0)));
}

export const pointer = {
    async move(x, y, steps = 1) {
        mouse ??= seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        const [x0, y0] = global.get_pointer();
        for (let i = 1; i <= steps; i++) {
            mouse.notify_absolute_motion(GLib.get_monotonic_time(), x0 + (x - x0) * i / steps, y0 + (y - y0) * i / steps);
            await sleep(16);
        }
    },
    async button(down, button = Clutter.BUTTON_PRIMARY) {
        mouse.notify_button(GLib.get_monotonic_time(), button, down ? Clutter.ButtonState.PRESSED : Clutter.ButtonState.RELEASED);
        await sleep(50);
    },
    async click(x, y, button) {
        await this.move(x, y);
        await this.button(true, button);
        await this.button(false, button);
    },
    async drag(from, to, steps = 12) {
        await this.move(...from);
        await this.button(true);
        await this.move(...to, steps);
        await sleep(100);
        await this.button(false);
    },
    center(actor) {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return [x + w / 2, y + h / 2];
    },
};

// changes a mocked system service: mock('/org/freedesktop/UPower/devices/DisplayDevice', iface, 'Percentage', GLib.Variant)
export const mock = (path, iface, name, value) => Gio.DBus.system.call_sync('org.spaces.Mock', '/mock', 'org.spaces.Mock',
    'Set', new GLib.Variant('(sssv)', [path, iface, name, value]), null, 0, -1, null);
export const mockCalls = () => Gio.DBus.system.call_sync('org.spaces.Mock', '/mock', 'org.spaces.Mock',
    'Calls', null, null, 0, -1, null).deepUnpack()[0];
