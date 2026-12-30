// SPDX-License-Identifier: GPL-2.0-or-later
// The large media view and the glass clock, seen: pictures in tests/out. The lock stays a lock throughout, the controls
// reach the player, the cover of a hostile player is not taken, and the prompt comes over all of it.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, shot, sleep, spaces, until} from './harness/lib.js';
import {checkPrompt, clockShown, desktop, dialog, draw, enable, FOLDER, guard, lock, lockSettings, lookup, scene, tell, unlock,
    wallpaper} from './lock-lib.js';

const face = () => lookup().stateObj._face;
const [WIDTH, HEIGHT] = GLib.getenv('SIZE').split(',')[0].split('x').map(Number);

function player(art) {
    const iface = `<node><interface name="org.mpris.MediaPlayer2.Player">
        ${['Previous', 'PlayPause', 'Next'].map(m => `<method name="${m}"/>`).join('')}
        ${Object.entries({PlaybackStatus: 's', Metadata: 'a{sv}', CanGoNext: 'b', CanGoPrevious: 'b', CanControl: 'b', Position: 'x'})
        .map(([n, t]) => `<property name="${n}" type="${t}" access="read"/>`).join('')}
        <property name="Shuffle" type="b" access="readwrite"/><property name="LoopStatus" type="s" access="readwrite"/>
        <property name="Volume" type="d" access="readwrite"/></interface></node>`;
    const pressed = [];
    const service = {
        PlaybackStatus: 'Playing', CanGoNext: true, CanGoPrevious: true, CanControl: true, Position: 83000000,
        Shuffle: false, LoopStatus: 'None', Volume: 0.6, url: art,
        get Metadata() {
            return new GLib.Variant('a{sv}', {
                'xesam:title': new GLib.Variant('s', 'Paper Lanterns'), 'xesam:artist': new GLib.Variant('as', ['The Low Tides']),
                'mpris:length': new GLib.Variant('x', 214000000), 'mpris:artUrl': new GLib.Variant('s', this.url),
            });
        },
        Previous: () => pressed.push('Previous'), PlayPause: () => pressed.push('PlayPause'), Next: () => pressed.push('Next'),
    };
    const object = Gio.DBusExportedObject.wrapJSObject(iface, service);
    object.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
    Gio.DBus.session.own_name('org.mpris.MediaPlayer2.test', Gio.BusNameOwnerFlags.NONE, null, null);
    const tellOf = name => {
        object.emit_property_changed(name, new GLib.Variant(name === 'Metadata' ? 'a{sv}' : 's', name === 'Metadata' ? service.Metadata.deepUnpack() : service[name]));
        object.flush();
    };
    return {pressed, service, art(url) {
        service.url = url;
        object.emit_property_changed('Metadata', service.Metadata);
        object.flush();
    }, tellOf};
}

const click = actor => actor.emit('clicked', Clutter.BUTTON_PRIMARY);
const locked = name => check(`${name}: still locked`, Main.screenShield.locked && Main.sessionMode.isLocked &&
    !Main.layoutManager.uiGroup.get_children().includes(null));

export async function run() {
    await spaces();
    Main.overview.hide();
    desktop.set_string('font-name', 'Ubuntu 11');
    const picture = scene([WIDTH, HEIGHT]);
    wallpaper(picture);
    tell(picture, FOLDER);
    const cover = draw(`${GLib.get_home_dir()}/cover.png`, 600, 600, (x, y) => {
        const d = Math.hypot(x - 210, y - 230);
        return d < 150 ? [250, 188, 80] : [200 - y / 6, 50 + x / 8, 110 + y / 6].map(Math.round);
    });
    const huge = draw(`${GLib.get_home_dir()}/huge.png`, 5000, 8, () => [0, 0, 0]);
    const music = player(`file://${cover}`);
    await sleep(800);
    await enable();
    lockSettings().set_strv('widgets', ['battery', 'devices', 'weather']);

    await lock();
    await until(clockShown, 5000);
    log('lock extension', lookup().state, `${lookup().error ?? ''}`);
    await until(() => face()?._art, 4000);
    await sleep(900);
    check('compact: the card has the cover', !!face()._art && face()._card.actor.visible);
    await shot(`immersive-compact-${HEIGHT}`);

    click(face()._card._cover);
    await sleep(900);
    const view = face()._immersive;
    check('the cover opens the large view', view.actor.visible && view.actor.opacity === 255 && !face()._card.actor.visible && !face()._content.visible);
    await until(() => view._elapsed.text === '1:23', 3000);
    check('progress is shown', view._elapsed.text === '1:23' && view._done.width > view._track.width * 0.3, view._elapsed.text);
    await shot(`immersive-large-${HEIGHT}`);
    const [, bottom] = view._close.get_transformed_position();
    check('everything is on the screen', bottom + view._close.height <= HEIGHT, bottom);
    locked('large view');

    click(view._play);
    click(view._next);
    click(view._shuffle);
    click(view._loop);
    view._volume.value = 0.25;
    await sleep(300);
    check('the controls reach the player', music.pressed.join() === 'PlayPause,Next' && music.service.Shuffle === true &&
        music.service.LoopStatus === 'Playlist' && music.service.Volume === 0.25,
    `${music.pressed} ${music.service.Shuffle} ${music.service.LoopStatus} ${music.service.Volume}`);

    // a real pointer click on a control must not ask for the prompt
    const mouse = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const at = async actor => {
        const [x, y] = actor.get_transformed_position();
        mouse.notify_absolute_motion(GLib.get_monotonic_time(), x + actor.width / 2, y + actor.height / 2);
        await sleep(100);
        mouse.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        await sleep(60);
        mouse.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
        await sleep(500);
    };
    await at(view._previous);
    check('a click on a control reaches it, not the prompt', music.pressed.at(-1) === 'Previous' && dialog()._adjustment.value === 0,
        `${music.pressed.at(-1)} ${dialog()._adjustment.value}`);

    await at(view._close);
    await sleep(600);
    check('back to the small card', !view.actor.visible && face()._content.visible && face()._content.opacity === 255 && face()._card.actor.visible);

    music.art(`file://${huge}`);
    await sleep(1500);
    check('a cover of absurd size is not taken', !face()._art);
    music.art('file:///dev/zero');
    await sleep(1500);
    check('nor a device', !face()._art && !guard().closed);
    music.art('https://example.invalid/cover.png');
    await sleep(1500);
    check('nor the web unless asked for', !face()._art && !guard().closed);
    music.art(`file://${cover}`);
    await until(() => face()._art, 4000);

    click(face()._card._cover);
    await sleep(700);
    await checkPrompt('over the large view');
    check('the prompt is in front of nothing of ours', face()._layer.visible === false);
    await shot(`immersive-prompt-${HEIGHT}`);
    locked('prompt');
    await unlock();
    check('unlocked: nothing of ours is left', !lookup().stateObj._guard || lookup().stateObj._guard.closed || !Main.screenShield._dialog);

    // other looks, for the eyes
    for (const [name, set] of [['stacked-left', s => (s.set_string('clock-style', 'stacked'), s.set_string('clock-align', 'left'))],
        ['light-wallpaper', () => {
            const white = draw(`${GLib.get_home_dir()}/white.png`, WIDTH, HEIGHT, (x, y) => [232 - y / 40, 236, 244].map(Math.round));
            wallpaper(white);
            tell(white);
        }],
        ['stripes', () => {
            const stripes = draw(`${GLib.get_home_dir()}/stripes.png`, WIDTH, HEIGHT,
                (x, y) => [[228, 60, 70], [250, 180, 30], [20, 200, 150], [40, 110, 200], [140, 70, 230]][Math.floor((x + y) / 90) % 5]);
            wallpaper(stripes);
            tell(stripes);
        }]]) {
        set(lockSettings());
        await sleep(500);
        await lock();
        await until(clockShown, 5000);
        await sleep(1500);
        check(`${name}: still ours`, !guard().closed);
        await shot(`immersive-${name}-${HEIGHT}`);
        await unlock();
    }
    log('done');
}
