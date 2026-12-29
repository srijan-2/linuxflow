// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling beside Tiling Assistant (G8): never two on one drag, whoever comes or goes first, and the switch to change that.
// run: SIZE=1920x1080 EXTRA=tiling-assistant@ubuntu.com
// its own preview complains when it is turned off in the middle of a drag:
// expect: Gjs_extension_moveHandler_TilePreview
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, log, pointer, press, sleep, SPACES, toggle, until} from '../harness/lib.js';
import {Apps, carry, drop, focus, rect, setup, stack, tap} from './tiling/client.js';

export async function run() {
    const [other] = env('EXTRA');
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    const keys = new Gio.Settings({schema_id: 'org.gnome.mutter.keybindings'});
    const user = () => mutter.get_user_value('edge-tiling')?.unpack() ?? null;
    mutter.set_boolean('edge-tiling', true); // so that "back as it was" means something
    await toggle(other);
    const {ext, settings, tiling} = await setup();
    const app = await new Apps('Tiles').start();
    const [a, b] = [await app.open('A'), await app.open('B')];
    const ours = () => !!tiling()._drag || !!tiling()._edges || tiling()._keys.has('tile-top');
    const noted = () => settings.get_value('paused-extensions').deepUnpack();
    const state = () => Main.extensionManager.lookup(other)?.state;
    const settle = async () => {
        await press(Clutter.KEY_Escape); // its popup
        await sleep(300);
    };

    check('it runs, so we do not tile', tiling()._rival.running && !ours());
    check('the setting is its own business', settings.get_string('edge-tiling-before') === '' && user() === false);
    await carry(a, 0, 500);
    await drop();
    await settle();
    check('its tile, not ours', a.isTiled && !tiling()._tiles.get(a), rect(a));
    await focus(b);
    await tap('Right');
    await settle();
    check('Super+Right is its', b.isTiled && !tiling()._tiles.get(b), rect(b));

    // groups work anyway, also with windows it has grouped itself
    const c = await app.open('C');
    await focus(a);
    await focus(c);
    await tap('group-window');
    check('groups by shortcut', tiling()._tiles.group(c)?.size === 2);
    const d = await app.open('D');
    d.move_resize_frame(true, 100, 100, 1500, 800);
    await focus(d);
    await focus(c);
    check('they are raised together', stack().indexOf('A') > stack().indexOf('D') && stack().endsWith('C'), stack());
    await focus(a);
    check('without the two getting in a loop', stack().endsWith('A'), stack());
    c.minimize();
    await sleep(600);
    check('and minimised', a.minimized);
    c.unminimize();
    await sleep(600);

    // it goes, it comes
    await toggle(other, false);
    await sleep(500);
    check('it goes: we take over', ours() && !tiling()._rival.running && user() === false && settings.get_string('edge-tiling-before') === 'true', user());
    check('GNOME keys are back, and ours to answer', keys.get_strv('toggle-tiled-left').join() === '<Super>Left');
    settings.set_boolean('side-by-side', false);
    await carry(d, 0, 500);
    await drop();
    check('our tile now', tiling()._tiles.isShown(d) && !d.isTiled, rect(d));
    await focus(d);
    await tap('Right');
    check('Super+Right is ours', rect(d).startsWith('964,40'), rect(d));
    await toggle(other);
    await sleep(500);
    check('it comes back: we stop at once', !ours() && !tiling()._tiles.get(d) && settings.get_string('edge-tiling-before') === '');
    await carry(d, 0, 500);
    await toggle(other, false); // in the middle of a drag
    await sleep(300);
    await toggle(other);
    await drop();
    await settle();
    log(`dropped after it went and came: ${rect(d)} its ${d.isTiled} ours ${!!tiling()._tiles.get(d)}`);
    check('never both', !(d.isTiled && tiling()._tiles.get(d)));
    await toggle(other, false);
    await sleep(300);
    await toggle(SPACES, false);
    check('all gone: the setting is the user’s', user() === true, user());

    // the switch in the preferences
    await toggle(other);
    await toggle(SPACES);
    await sleep(300);
    check('it does not go by itself', state() === 1);
    settings.set_boolean('replace-tiling-assistant', true);
    check('asked to: it is turned off', await until(() => state() === 2, 3000), state());
    await until(ours, 2000);
    check('and we tile', ours() && other in noted());
    ext.disable(); // lock
    check('a locked screen does not bring it back', state() === 2);
    await ext.enable();
    await sleep(500);
    check('nor unlocking', state() === 2 && ours());
    settings.set_boolean('replace-tiling-assistant', false);
    check('switched back: it returns', await until(() => state() === 1, 3000) && !ours() && !Object.keys(noted()).length, state());
    settings.set_boolean('replace-tiling-assistant', true);
    await until(() => state() === 2 && ours(), 3000);
    ext._settings.set_boolean('module-tiling', false);
    check('Tiling turned off: it returns too', await until(() => state() === 1, 3000), state());
    ext._settings.set_boolean('module-tiling', true);
    check('and goes again with Tiling', await until(() => state() === 2 && ours(), 3000), state());
    await toggle(SPACES, false);
    check('Spaces turned off: it returns', await until(() => state() === 1, 3000), state());
    await toggle(SPACES);
    check('and goes again with Spaces', await until(() => state() === 2 && ours(), 3000), state());
    ext._settings.set_boolean('module-tiling', false);
    ext._settings.set_boolean('module-tiling', true);
    await sleep(500);
    check('off and on at once changes nothing', state() === 2 && ours() && settings.get_boolean('replace-tiling-assistant'), state());
    await toggle(other); // by hand, somewhere else
    await sleep(500);
    check('turned on by hand: that counts', state() === 1 && !ours() && !settings.get_boolean('replace-tiling-assistant'), state());
    await toggle(other, false);
    await sleep(300);
    await toggle(SPACES, false);
    check('and the setting is still the user’s', user() === true, user());
    await pointer.move(900, 500);
}
