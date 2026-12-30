// SPDX-License-Identifier: GPL-2.0-or-later
// Whatever goes wrong in Spaces Lock, GNOME's lock screen is there, its prompt works, and the next lock is fine again.
// Provokes messages in the log on purpose: "Spaces Lock: left the lock screen to GNOME" and "could not clean up".
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, shot, sleep, spaces, until} from './harness/lib.js';
import {CACHE, checkPrompt, checkStock, clockShown, dialog, draw, enable, FOLDER, guard, lock, lookup, player, scene, tell, unlock,
    wallpaper} from './lock-lib.js';

const boom = () => {
    throw new Error(`boom ${GLib.get_home_dir()}/private-name.png`);
};
const messages = [];

export async function run() {
    await spaces();
    Main.overview.hide();
    const picture = scene();
    wallpaper(picture);
    await enable();
    await lock();
    const {Face} = await import(lookup().dir.get_child('face.js').get_uri());
    const {Media} = await import(lookup().dir.get_child('media.js').get_uri());
    await unlock();
    const {describe, Guard} = await import(lookup().dir.get_child('guard.js').get_uri());
    const {fail} = Guard.prototype;
    Guard.prototype.fail = function (e) {
        if (!this.closed)
            messages.push(describe(e));
        fail.call(this, e);
    };

    // --- files that are not what they should be: the clock is there, in front of a picture that can be shown ---
    const good = {version: 1, picture, files: [picture, picture], blend: 0, depth: FOLDER};
    const write = data => GLib.file_set_contents(`${CACHE}/current.json`, typeof data === 'string' ? data : JSON.stringify(data));
    const [, whole] = GLib.file_get_contents(picture);
    const cut = `${GLib.get_home_dir()}/cut.png`, text = `${GLib.get_home_dir()}/text.png`, pipe = `${GLib.get_home_dir()}/pipe.png`;
    GLib.file_set_contents(cut, whole.slice(0, whole.length / 3));
    GLib.file_set_contents(text, 'not a picture');
    GLib.spawn_command_line_sync(`mkfifo ${pipe}`);
    const front = `${FOLDER}/foreground.png`, meta = `${FOLDER}/meta.json`;
    const [, front0] = GLib.file_get_contents(front);
    const [, meta0] = GLib.file_get_contents(meta);
    const instead = (file, make) => () => {
        write(good);
        GLib.unlink(file);
        make?.();
    };
    const files = {
        'no current.json': () => tell(null),
        'current.json cut off': () => write('{"version": 1, "files": ['),
        'current.json empty': () => write(''),
        'current.json is null': () => write('null'),
        'current.json of another version': () => write({...good, version: 2}),
        'current.json with wrong types': () => write({version: 1, picture: 5, files: 'abc', blend: 'x', depth: {}}),
        'current.json far too large': () => write(JSON.stringify({...good, more: 'x'.repeat(100000)})),
        'current.json is a pipe': instead(`${CACHE}/current.json`, () => GLib.spawn_command_line_sync(`mkfifo ${CACHE}/current.json`)),
        'picture gone': () => write({...good, files: ['/nowhere/a.png', picture]}),
        'picture is a folder': () => write({...good, files: ['/usr', '/usr']}),
        'picture is a pipe': () => write({...good, files: [pipe, pipe]}),
        'picture is text': () => write({...good, files: [text, text]}),
        'picture cut off': () => write({...good, files: [cut, cut]}),
        'relative path': () => write({...good, files: ['scene.png', 'scene.png']}),
        'depth folder elsewhere': () => write({...good, depth: `${FOLDER}/../../../../tmp`}),
        'foreground gone': instead(front),
        'foreground cut off': instead(front, () => GLib.file_set_contents(front, front0.slice(0, front0.length / 2))),
        'foreground of another size': instead(front, () => draw(front, 64, 36, () => [0, 0, 0, 255], true)),
        'foreground without alpha': instead(front, () => draw(front, 1920, 1080, () => [0, 0, 0])),
        'meta.json gone': instead(meta),
        'meta.json broken': instead(meta, () => GLib.file_set_contents(meta, '{"version": 1, "size": 3}')),
    };
    for (const [name, prepare] of Object.entries(files)) {
        prepare();
        await lock();
        const shown = await until(clockShown, 5000);
        // what of a cut off picture can be read is shown, by GNOME on the desktop too
        const flat = name.endsWith('cut off') || !dialog().get_first_child().get_next_sibling().get_children().some(function masked(actor) {
            // the glass of the digits is an effect too; only the one that hides them behind the picture counts
            return actor.get_effects().some(e => e.constructor.name.includes('Behind')) || actor.get_children().some(masked);
        });
        check(`${name}: a flat clock`, shown && flat && !guard().closed, `shown ${shown}, flat ${flat}, ${messages}`);
        if (name === 'picture cut off') {
            await sleep(500);
            await shot('lock-cut-off');
        }
        await checkPrompt(name);
        await unlock();
        GLib.unlink(`${CACHE}/current.json`);
        GLib.file_set_contents(front, front0);
        GLib.file_set_contents(meta, meta0);
    }
    check('none of that is an error', !messages.length, messages);

    // --- code that throws, one after the other; everything of ours goes ---
    write(good);
    const patched = (object, name, value = boom) => {
        const before = Object.getOwnPropertyDescriptor(object, name);
        return {on: () => Object.defineProperty(object, name, {configurable: true, writable: true, value}),
            off: () => before ? Object.defineProperty(object, name, before) : delete object[name]};
    };
    const fails = async (name, during, off = () => {}) => {
        const count = messages.length;
        await lock();
        await during?.();
        check(`${name}: noticed and closed`, await until(() => guard().closed, 5000) && messages.length === count + 1, messages.slice(count));
        checkStock(name);
        await checkPrompt(name);
        off();
        await unlock();
        await lock();
        check(`${name}: the next lock is fine`, await until(clockShown, 5000) && !guard().closed);
        await unlock();
    };
    for (const name of ['show', '_showPictures', '_hideStockClock', '_curtain', '_showClock', '_startTime', '_tick', '_arrange', '_addClock',
        '_shade', '_enter']) {
        const patch = patched(Face.prototype, name);
        patch.on();
        await fails(`${name}() throws`, null, patch.off);
    }
    const settings = patched(lookup().stateObj, 'getSettings');
    settings.on();
    await fails('settings missing', null, settings.off);

    // changed Shell internals: gone while ours starts, back for GNOME afterwards
    for (const name of ['_clock', '_stack', '_adjustment', '_backgroundGroup', '_notificationsBox']) {
        let value;
        const changed = Main.sessionMode.connect('updated', () => {
            Main.sessionMode.disconnect(changed);
            value = dialog()[name];
            dialog()[name] = undefined;
            GLib.idle_add(GLib.PRIORITY_HIGH, () => {
                if (!guard()?.closed)
                    return GLib.SOURCE_CONTINUE;
                dialog()[name] = value;
                return GLib.SOURCE_REMOVE;
            });
        });
        await fails(`no dialog.${name}`);
    }
    let kept;
    const changed = Main.sessionMode.connect('updated', () => {
        Main.sessionMode.disconnect(changed);
        // GNOME still needs it in this moment, ours comes a little later
        Promise.resolve().then(() => {
            kept = dialog();
            Main.screenShield._dialog = null;
        });
        GLib.idle_add(GLib.PRIORITY_HIGH, () => {
            if (!kept || !guard()?.closed)
                return GLib.SOURCE_CONTINUE;
            Main.screenShield._dialog = kept;
            return GLib.SOURCE_REMOVE;
        });
    });
    await fails('no Main.screenShield._dialog');

    // later, in callbacks of signals, timers, the bus and while painting
    const face = () => lookup().stateObj._face;
    const later = {
        'the minute timer': () => {
            face()._tick = boom;
            face()._wall.notify('clock');
        },
        'a signal of GNOME’s transition': () => {
            face()._layer.set_opacity = null;
            Object.defineProperty(face()._layer, 'opacity', {set: boom});
            dialog()._adjustment.notify('value');
        },
        'a callback before drawing': () => {
            face()._arrange = boom;
            dialog()._notificationsBox.notify('visible');
        },
        'painting': () => {
            const effect = function find(actor) {
                return actor.get_effects()[0] ?? actor.get_children().map(find).find(Boolean);
            }(face()._content);
            check('there is something behind which the clock stands', !!effect);
            effect._part = null;
            effect.queue_repaint();
        },
        'the player on the bus': () => {
            const patch = patched(Media.prototype, 'now');
            Object.defineProperty(Media.prototype, 'now', {configurable: true, get: boom});
            const music = player();
            until(() => guard().closed).then(() => (music.stop(), patch.off()));
        },
        'the answer about the screen’s power': () => {
            const real = Object.getOwnPropertyDescriptor(Gio.DBusConnection.prototype, 'call');
            Gio.DBusConnection.prototype.call = async () => boom();
            face()._stopTime = () => {};
            global.backend.get_monitor_manager().emit('power-save-mode-changed', 0);
            Object.defineProperty(Gio.DBusConnection.prototype, 'call', real);
        },
    };
    for (const [name, provoke] of Object.entries(later)) {
        await fails(name, async () => {
            await until(clockShown);
            await sleep(500);
            provoke();
        });
    }

    // --- disable() ---
    await lock();
    await until(clockShown);
    face()._layer.destroy = boom;
    face()._stopTime = boom;
    let gone = false;
    face()._layer.connect('destroy', () => (gone = true));
    await unlock();
    check('disable() goes on after exceptions', lookup().state === 2 && !lookup().stateObj._guard, lookup().state);
    check('and GNOME takes the rest with its dialog', gone);
    await lock();
    check('the next lock is fine', await until(clockShown, 5000));
    await unlock();
    check('no message names a file or its text', !messages.some(m => /\/|boom|private|scene/.test(m)), messages);
    log(`messages: ${[...new Set(messages)].join(', ')}`);
}
