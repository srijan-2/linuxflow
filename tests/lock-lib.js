// SPDX-License-Identifier: GPL-2.0-or-later
// What the lock screen tests share: made-up wallpapers with something in front, the files the Depth module would leave
// for them, locking and unlocking, and reading screenshots.
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, OUT, press, shot, sleep, until} from './harness/lib.js';

export const LOCK = 'spaces-lock@antimatter-labs';
export const CACHE = `${GLib.get_user_cache_dir()}/spaces/depth`;
export const lookup = () => Main.extensionManager.lookup(LOCK);
export const guard = () => lookup().stateObj._guard;
export const dialog = () => Main.screenShield._dialog;
export const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
export const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});

export function lockSettings() {
    const source = Gio.SettingsSchemaSource.new_from_directory(lookup().dir.get_child('schemas').get_path(),
        Gio.SettingsSchemaSource.get_default(), false);
    return new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.spaces-lock', false)});
}

// A picture file. paint(x, y) -> [r, g, b] or, with alpha, [r, g, b, a]
export function draw(path, width, height, paint, alpha = false) {
    const n = alpha ? 4 : 3;
    const bytes = new Uint8Array(width * height * n);
    for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i += n)
            bytes.set(paint(x, y), i);
    }
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700);
    GdkPixbuf.Pixbuf.new_from_bytes(bytes, GdkPixbuf.Colorspace.RGB, alpha, 8, width, height, width * n).savev(path, 'png', [], []);
    return path;
}

// A dusk sky with a dark mountain whose peak reaches into the clock. Returns the wallpaper; its cut-out is in FOLDER.
export const FOLDER = `${CACHE}/${'ab'.repeat(16)}`;
export function scene([width, height] = [1920, 1080], edge = 0.27) {
    const mountain = (x, y) => y > height * (edge + Math.abs(x / width - 0.5) * 1.1);
    const paint = (x, y) => mountain(x, y) ? [26, 34, 44] : [70 + 90 * y / height, 90 + 40 * y / height, 150].map(Math.round);
    const file = draw(`${GLib.get_home_dir()}/scene.png`, width, height, paint);
    draw(`${FOLDER}/foreground.png`, width, height, (x, y) => [...paint(x, y), mountain(x, y) ? 255 : 0], true);
    GLib.file_set_contents(`${FOLDER}/meta.json`, JSON.stringify({version: 1, size: [width, height]}));
    return file;
}

// what the Depth module writes; null: nothing there
export function tell(picture, depth = null, more = {}) {
    const file = `${CACHE}/current.json`;
    GLib.mkdir_with_parents(CACHE, 0o700);
    if (picture === null)
        GLib.unlink(file);
    else
        GLib.file_set_contents(file, JSON.stringify({version: 1, picture, files: [picture, picture], blend: 0, depth, ...more}));
}

export function wallpaper(path) {
    for (const key of ['picture-uri', 'picture-uri-dark'])
        background.set_string(key, `file://${path}`);
    background.set_string('picture-options', 'zoom');
}

export async function enable() {
    await until(() => lookup());
    Main.extensionManager.enableExtension(LOCK);
    await sleep(500);
}

// Locks, waits for the blank screen and wakes it up without going to the prompt.
export async function lock({wake = true} = {}) {
    Main.screenShield.lock(true);
    await until(() => Main.screenShield.active);
    if (!wake)
        return;
    await press(Clutter.KEY_Shift_L);
    await until(() => !Main.screenShield._shortLightbox.visible);
}

export async function unlock() {
    Main.screenShield.deactivate(false); // what a right password leads to
    await until(() => !Main.screenShield.locked && !dialog() && Main.sessionMode.currentMode === 'user');
    await sleep(100);
}

// our layer, or undefined
export const layer = () => {
    const children = dialog()?.get_children() ?? [];
    return children.length > 2 ? children[1] : undefined;
};
export const clockShown = () => !!lookup().stateObj?._face?._content;

// every text in our layer
export const texts = (actor = layer()) => [...actor instanceof Clutter.Text ? [actor.text] : [], ...actor.get_children().flatMap(texts)];

// GNOME's own lock screen, whole and with nothing of ours in it
export function checkStock(name) {
    const d = dialog();
    const ok = d.get_children().length === 2 && !d._clock.has_clip && d._clock.visible && d._clock.opacity === 255 &&
        d._clock.get_parent() === d._stack && d.visible && Main.screenShield.locked;
    check(`${name}: GNOME’s own lock screen`, ok, `${d.get_children().length} children, clip ${d._clock?.has_clip}`);
}

// GNOME's prompt comes with a key, has the focus, and holds what was typed
export async function checkPrompt(name, text = 'x') {
    for (const c of text)
        await press(Clutter.unicode_to_keysym(c.codePointAt(0)));
    const entry = () => dialog()?._authPrompt?._entry;
    const ok = await until(() => entry()?.contains(global.stage.get_key_focus()) && entry().get_text() === text, 4000);
    check(`${name}: the prompt comes, has the focus and every letter`, ok, `${entry()?.get_text().length} letters`);
    // GNOME itself complains when the lock screen goes in the middle of its transition or before GDM has asked
    await until(() => dialog()._adjustment.value === 1 && dialog()._authPrompt._queryingService);
}

export async function pixels(name) {
    await shot(name);
    const pixbuf = GdkPixbuf.Pixbuf.new_from_file(`${OUT}/${name}.png`);
    const bytes = pixbuf.read_pixel_bytes().toArray();
    return {
        at: (x, y) => bytes.subarray(y * pixbuf.rowstride + x * pixbuf.n_channels, y * pixbuf.rowstride + x * pixbuf.n_channels + 3),
        width: pixbuf.width, height: pixbuf.height,
    };
}

// largest difference of any channel, and the share of pixels that differ by more than 2
export function difference(a, b, {x, y, width, height} = {x: 0, y: 0, width: a.width, height: a.height}) {
    let max = 0, many = 0;
    for (let j = y; j < y + height; j++) {
        for (let i = x; i < x + width; i++) {
            const [p, q] = [a.at(i, j), b.at(i, j)];
            const d = Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]));
            max = Math.max(max, d);
            many += d > 2;
        }
    }
    return {max, share: many / (width * height)};
}

// A media player on the session bus. Returns {pressed: [methods], set(status, title), stop()}.
export function player(title = 'A Song Title', artist = 'Some Artist') {
    const iface = `<node><interface name="org.mpris.MediaPlayer2.Player">
        ${['Previous', 'PlayPause', 'Next'].map(m => `<method name="${m}"/>`).join('')}
        ${Object.entries({PlaybackStatus: 's', Metadata: 'a{sv}', CanGoNext: 'b', CanGoPrevious: 'b', CanControl: 'b', CanPlay: 'b'})
        .map(([name, type]) => `<property name="${name}" type="${type}" access="read"/>`).join('')}
        </interface></node>`;
    const pressed = [];
    const metadata = () => new GLib.Variant('a{sv}', {
        'xesam:title': new GLib.Variant('s', title), 'xesam:artist': new GLib.Variant('as', [artist]),
    });
    const service = {
        PlaybackStatus: 'Playing', get Metadata() { return metadata(); }, CanGoNext: true, CanGoPrevious: false, CanControl: true, CanPlay: true,
        Previous: () => pressed.push('Previous'), PlayPause: () => pressed.push('PlayPause'), Next: () => pressed.push('Next'),
    };
    const object = Gio.DBusExportedObject.wrapJSObject(iface, service);
    object.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
    const name = Gio.DBus.session.own_name('org.mpris.MediaPlayer2.test', Gio.BusNameOwnerFlags.NONE, null, null);
    return {
        pressed,
        set(status, newTitle) {
            service.PlaybackStatus = status;
            title = newTitle ?? title;
            object.emit_property_changed('PlaybackStatus', new GLib.Variant('s', status));
            object.emit_property_changed('Metadata', metadata());
            object.flush();
        },
        stop() {
            Gio.DBus.session.unown_name(name);
            object.unexport();
        },
    };
}
