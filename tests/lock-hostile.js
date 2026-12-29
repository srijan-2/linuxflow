// SPDX-License-Identifier: GPL-2.0-or-later
// Programs of the same user that misbehave while the screen is locked: a player with ever new titles once hung the Shell
// for good. Not finishing is a failure.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, sleep, spaces, until} from './harness/lib.js';
import {checkPrompt, checkStock, clockShown, desktop, dialog, draw, enable, FOLDER, guard, lock, lookup, player, scene, tell, unlock,
    wallpaper} from './lock-lib.js';

const face = () => lookup().stateObj._face;
const here = Gio.File.new_for_uri(import.meta.url).get_parent();
const flood = (...numbers) => Gio.Subprocess.new(['/usr/bin/python3', here.get_child('harness/flood.py').get_path(), ...numbers.map(String)],
    Gio.SubprocessFlags.NONE);

// the longest time, in ms, in which nothing else got a turn
async function stall(ms) {
    let last = GLib.get_monotonic_time(), worst = 0;
    const id = GLib.timeout_add(GLib.PRIORITY_HIGH, 5, () => {
        const now = GLib.get_monotonic_time();
        worst = Math.max(worst, (now - last) / 1000);
        last = now;
        return GLib.SOURCE_CONTINUE;
    });
    await sleep(ms);
    GLib.source_remove(id);
    return worst;
}

export async function run() {
    await spaces();
    Main.overview.hide();
    const picture = scene();
    wallpaper(picture);
    tell(picture, FOLDER);
    await enable();
    await lock();
    await until(clockShown);
    const load = file => import(lookup().dir.get_child(file).get_uri());
    const [{Face}, {Guard}, {Media}] = await Promise.all(['face.js', 'guard.js', 'media.js'].map(load));
    await unlock();

    // --- 200 new titles a second ---
    const {_addClock: build} = Face.prototype;
    let built = 0;
    Face.prototype._addClock = function (...args) {
        built++;
        return build.apply(this, args);
    };
    let program = flood(1, 200, 60);
    await lock();
    check('a restless player is shown', await until(() => face()?._card?.actor.visible, 5000));
    await sleep(1000);
    const title = face()._card._title.text;
    built = 0;
    const worst = await stall(15000);
    check('200 new titles a second for 15 s: the Shell answers', worst < 1000, worst);
    check('the title follows, in the middle', face()._card._title.text !== title &&
        Math.abs(face()._card.actor.x * 2 + face()._card.actor.width - 1920) <= 2, face()._card._title.text);
    check('and the clock is not made anew for it', built <= 3, built); // the date, GNOME's hint
    await checkPrompt('during that', 'abc');
    const shown = face()._card._title.text;
    const behind = await stall(8000);
    check('8 s more behind the prompt', behind < 1000 && face()._card._title.text === shown, behind);
    dialog()._adjustment.value = 0;
    check('back at the clock the title is a new one', await until(() => face()._card._title.text !== shown, 3000));
    await unlock();
    program.force_exit();
    Face.prototype._addClock = build;

    // --- 300 players ---
    program = flood(300, 0, 60);
    await sleep(3000);
    await lock();
    await until(clockShown);
    await sleep(4000);
    check('300 players: only some are listened to', face()._media._players.size === 16 && !face()._media._pending, face()._media._players.size);
    await checkPrompt('300 players');
    await unlock();
    program.force_exit();
    await sleep(500);

    // --- errors where nobody waits for the answer ---
    const {_drop: drop} = Media.prototype;
    Media.prototype._drop = function (name) {
        if (!this._guard.closed)
            throw new Error('boom');
        drop.call(this, name);
    };
    const music = player();
    await lock();
    check('an error while a player is added: noticed', await until(() => guard()?.closed, 5000));
    checkStock('and then');
    await unlock();
    Media.prototype._drop = drop;
    music.stop();
    const closed = new Guard();
    closed.close();
    let ran = false;
    closed.undo(() => (ran = true));
    check('what starts after the end is undone at once', ran && !closed._steps.length);

    // --- a cut-out far larger than Spaces makes them ---
    const front = `${FOLDER}/foreground.png`, meta = `${FOLDER}/meta.json`;
    const before = [front, meta].map(file => [file, GLib.file_get_contents(file)[1]]);
    draw(front, 4000, 100, () => [0, 0, 0, 255], true);
    GLib.file_set_contents(meta, JSON.stringify({version: 1, size: [4000, 100]}));
    await lock();
    check('a cut-out that is too large is not used', await until(clockShown, 5000) && !face()._front && !guard().closed);
    await unlock();
    before.forEach(([file, bytes]) => GLib.file_set_contents(file, bytes));

    // --- accessibility settings, from the menu on the lock screen ---
    const contrast = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
    await lock();
    await until(clockShown);
    contrast.set_boolean('high-contrast', true);
    check('high contrast while locked', await until(() => face()?._highContrast && clockShown(), 5000));
    desktop.set_double('text-scaling-factor', 1.5);
    check('larger text while locked', await until(() => face()?._textScale === 1.5 && clockShown(), 5000));
    contrast.reset('high-contrast');
    desktop.reset('text-scaling-factor');
    check('and back', await until(() => !face()?._highContrast && face()?._textScale === 1 && clockShown(), 5000));

    // --- something that keeps changing the lock screen ---
    const extra = new St.Widget();
    const swap = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
        if (extra.get_parent())
            dialog()._stack.remove_child(extra);
        else
            dialog()._stack.add_child(extra);
        return GLib.SOURCE_CONTINUE;
    });
    check('it gets the lock screen to itself', await until(() => guard().closed, 8000));
    checkStock('and then');
    GLib.source_remove(swap);
    extra.destroy();
    await checkPrompt('after that');
    await unlock();
    await lock();
    check('the next lock is fine', await until(clockShown, 5000) && !guard().closed);
    await unlock();
}
