// SPDX-License-Identifier: GPL-2.0-or-later
// Spaces Lock runs only while the screen is locked, the main extension only while it is not. The prompt is GNOME's and
// works from every situation; nothing is left behind after many locks; nothing runs while the screen is off.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';

import {check, log, mockCalls, pointer, press, shot, sleep, SPACES, spaces, until} from './harness/lib.js';
import {checkPrompt, clockShown, dialog, enable, FOLDER, guard, layer, LOCK, lock, lockSettings, lookup, player, scene, tell, texts, unlock,
    wallpaper} from './lock-lib.js';

const state = uuid => Main.extensionManager.lookup(uuid)?.state;
const [ACTIVE, INACTIVE] = [1, 2];
const face = () => lookup().stateObj._face;

// 0: on, 3: off, as the power settings of GNOME do it
const power = mode => Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
    'org.freedesktop.DBus.Properties', 'Set',
    new GLib.Variant('(ssv)', ['org.gnome.Mutter.DisplayConfig', 'PowerSaveMode', new GLib.Variant('i', mode)]), null, 0, -1, null, null);

function memory() {
    System.gc();
    const [, status] = GLib.file_get_contents('/proc/self/status');
    return Number(/RssAnon:\s+(\d+)/.exec(new TextDecoder().decode(status))[1]) / 1024;
}

export async function run({openWindow, windows}) {
    await spaces();
    Main.overview.hide();
    const picture = scene();
    wallpaper(picture);
    tell(picture, FOLDER);
    await enable();
    check('not running while the session is open', state(LOCK) !== ACTIVE && state(SPACES) === ACTIVE, state(LOCK));

    // --- 30 times ---
    const faces = [];
    for (let round = 1; round <= 30; round++) {
        await lock();
        const ok = await until(() => state(LOCK) === ACTIVE && state(SPACES) === INACTIVE && clockShown(), 5000);
        const {_guard: used} = lookup().stateObj;
        if (round % 10 === 1)
            await checkPrompt(`round ${round}`, 'abc');
        const {_wall: wall} = face();
        faces.push(new WeakRef(face()));
        await unlock();
        const off = await until(() => state(LOCK) === INACTIVE && state(SPACES) === ACTIVE);
        if (!ok || !off || !wall || used._steps.length || !used.closed || guard())
            check(`round ${round}`, false, `${ok} ${off} ${used._steps.length}`);
    }
    await sleep(500);
    check('30 times on while locked and off afterwards, every step undone', true);
    const used = memory(); // collects garbage
    await sleep(1000);
    memory();
    // a few of 30 may wait for the next collection
    const alive = faces.filter(ref => ref.deref()).length;
    log(`memory: ${used.toFixed(0)} MB after 30 locks`);
    check('nothing keeps what earlier locks used', alive <= 5, alive);

    // --- typing at once, without waiting for anything ---
    Main.screenShield.lock(true);
    await until(() => Main.screenShield.active); // GNOME takes no keys before the screen is black
    await checkPrompt('typing right after locking', 'secret');
    check('our layer is gone with the prompt', !layer().visible && layer().opacity === 0);
    await press(Clutter.KEY_Return);
    check('a wrong password: GNOME says so and asks again', await until(() => mockCalls().includes('AnswerQuery secret')) &&
        await until(() => dialog()._authPrompt._message.text.startsWith('Sorry')), dialog()._authPrompt._message.text);
    check('the screen stays locked', Main.screenShield.locked && !guard().closed);
    await until(() => dialog()._authPrompt._queryingService); // GNOME's pause after a failure
    await press(Clutter.KEY_Escape); // asks anew
    await sleep(200);
    await press(Clutter.KEY_Escape);
    check('Escape leads back to the clock', await until(() => dialog()._adjustment.value === 0 && layer().visible && layer().opacity === 255));
    await checkPrompt('and a key to the prompt again', 'right');
    await press(Clutter.KEY_Return);
    check('the right password unlocks', await until(() => !Main.screenShield.locked && !dialog()));
    await until(() => state(LOCK) === INACTIVE);

    // --- the other ways to the prompt ---
    const ways = {
        click: () => pointer.click(300, 900),
        'click on the clock': () => pointer.click(960, 300),
        scrolling: async () => {
            const wheel = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            wheel.notify_discrete_scroll(GLib.get_monotonic_time(), Clutter.ScrollDirection.DOWN, Clutter.ScrollSource.WHEEL);
            await sleep(100);
        },
    };
    for (const [name, go] of Object.entries(ways)) {
        await lock();
        await until(clockShown);
        await go();
        check(`${name}: the prompt comes`, await until(() => dialog()._adjustment.value === 1, 3000), dialog()._adjustment.value);
        await unlock();
    }
    await lock();
    await until(clockShown);
    // what a finger does: GNOME's swipe tracker sets the progress
    dialog()._swipeTracker.emit('begin', Main.layoutManager.primaryIndex);
    dialog()._swipeTracker.emit('update', 0.5);
    check('half a swipe: half of each', dialog()._promptBox.opacity === 127 && Math.abs(layer().opacity - 127) <= 1, layer().opacity);
    await shot('lock-swipe');
    dialog()._swipeTracker.emit('end', 200, 1);
    check('the rest of it', await until(() => dialog()._adjustment.value === 1 && !layer().visible));
    await unlock();

    // --- locking while something else has the screen ---
    openWindow('something private');
    await until(() => windows().length);
    const modal = new ModalDialog.ModalDialog();
    const situations = {
        overview: [() => Main.overview.show(), () => Main.overview.hide()],
        'a menu': [() => Main.panel.statusArea.quickSettings.menu.open(), () => Main.panel.statusArea.quickSettings.menu.close()],
        'a modal dialog': [() => modal.open(), () => modal.close()],
        'the run dialog': [() => Main.openRunDialog(), () => Main.runDialog?.close()],
    };
    for (const [name, [open, close]] of Object.entries(situations)) {
        open();
        await sleep(700);
        await lock();
        check(`${name}: locked, with the clock`, await until(clockShown, 5000) && Main.screenShield.locked);
        const shown = texts().filter(Boolean);
        check(`${name}: only the time, the date and GNOME’s hint are there`, shown.length === 3 && !/private/.test(shown.join()), shown.length);
        await shot(`lock-over-${name.replace(/\W+/g, '-')}`);
        await checkPrompt(name);
        await unlock();
        close();
        await sleep(500);
    }
    windows().forEach(w => w.delete(global.get_current_time()));

    // --- in the middle of GNOME's animations ---
    for (const wait of [0, 30, 100, 200, 400, 700]) {
        Main.screenShield.lock(true);
        await sleep(wait);
        Main.layoutManager.emit('monitors-changed'); // ours starts anew, and GNOME makes its background anew
        await sleep(wait / 2);
        Main.screenShield.deactivate(false);
        await sleep(200); // sooner, GNOME's calendar complains about itself
        Main.screenShield.lock(true);
        await until(() => Main.screenShield.active);
        await press(Clutter.KEY_Shift_L);
        check(`locked again after ${wait} ms: one clock`, await until(clockShown, 5000) && !guard().closed &&
            dialog().get_children().length === 3, dialog().get_children().length);
        await unlock();
    }

    // --- media ---
    const settings = lockSettings();
    const music = player('Title <b>one</b>\nline', 'Artist');
    const card = () => face()._card;
    await lock();
    check('the running player is shown', await until(() => card()?.actor.visible, 5000));
    check('its title is plain text on one line', card()._title.text === 'Title <b>one</b> line' && card()._artist.text === 'Artist', card()._title.text);
    await sleep(400);
    await pointer.click(...pointer.center(card()._play));
    await pointer.click(...pointer.center(card()._next));
    await sleep(300);
    check('its buttons work', music.pressed.join() === 'PlayPause,Next', music.pressed);
    check('and do not lead to the prompt', dialog()._adjustment.value === 0);
    check('what the player cannot do is no button', !card()._previous.reactive);
    check('no button can take the keyboard', ![card()._play, card()._next, card()._previous].some(b => b.can_focus));
    music.set('Paused', 'Another');
    check('it follows the player', await until(() => card()._title.text === 'Another' && card()._play.icon_name.includes('start')));
    music.set('Stopped');
    check('and goes when that stops', await until(() => !card().actor.visible));
    music.set('Playing');
    await unlock();
    settings.set_boolean('show-media-title', false);
    await lock();
    await until(() => card()?.actor.visible);
    check('titles hidden: buttons only', card().actor.visible && !card()._title.visible && !card()._title.text && !card()._artist.text);
    await shot('lock-media-hidden');
    await unlock();
    settings.reset('show-media-title');
    const notifications = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
    notifications.set_boolean('show-in-lock-screen', false);
    await lock();
    await until(() => card()?.actor.visible);
    check('GNOME hides notifications: titles too', !card()._title.text);
    await unlock();
    notifications.reset('show-in-lock-screen');
    settings.set_boolean('show-media', false);
    await lock();
    await until(clockShown);
    check('media off: nothing of it', !card() && !face()._media);
    await unlock();
    settings.reset('show-media');
    music.stop();

    // --- screen off ---
    await lock();
    await until(clockShown);
    await sleep(6000); // GNOME's hint has come
    power(3);
    check('no clock runs while the screen is off', await until(() => !face()._wall));
    await sleep(500);
    let frames = 0;
    const paint = global.stage.connect('after-paint', () => frames++);
    await sleep(5000);
    check('and nothing is painted', frames === 0, frames);
    global.stage.disconnect(paint);
    face()._rows.forEach(row => (row.text = '--')); // as if hours had passed
    power(0);
    check('on again: the right time', await until(() => face()._wall && /^\d+:\d+$/.test(face()._rows[0].text)), face()._rows[0].text);
    await unlock();
    check('off again afterwards', await until(() => state(LOCK) !== ACTIVE && state(SPACES) === ACTIVE), `${state(LOCK)} ${state(SPACES)}`);
}
