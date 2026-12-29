// SPDX-License-Identifier: GPL-2.0-or-later
// SIZE=1920x1080,1280x720: the clock on the primary monitor, the picture on all; a monitor goes while locked.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, shot, sleep, spaces, until} from './harness/lib.js';
import {checkPrompt, clockShown, difference, draw, enable, FOLDER, guard, layer, lock, lookup, pixels, scene, tell, unlock, wallpaper} from './lock-lib.js';

const face = () => lookup().stateObj._face;
const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});

const display = (method, args) => new Promise((resolve, reject) => Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig',
    '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', method, args, null, 0, -1, null, (bus, result) => {
        try {
            resolve(bus.call_finish(result));
        } catch (e) {
            reject(e);
        }
    }));

// keeps only these monitors, side by side, the first one primary
async function use(...indices) {
    const [serial, monitors] = (await display('GetCurrentState', null)).recursiveUnpack();
    let x = 0;
    const logical = indices.map((index, i) => {
        const [[connector], modes] = monitors[index];
        const [mode, width] = modes[0];
        x += width;
        return [x - width, 0, 1, 0, i === 0, [[connector, mode, {}]]];
    });
    await display('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, 1, logical, {}]));
    await until(() => Main.layoutManager.monitors.length === indices.length);
}

export async function run() {
    await spaces();
    Main.overview.hide();
    const picture = scene();
    const other = draw(`${GLib.get_home_dir()}/other.png`, 1920, 1080, () => [40, 120, 60]);
    await enable();
    const right = {x: 1920, y: 0, width: 1280, height: 720};
    const compare = async name => {
        await sleep(800);
        const before = await pixels('lock-monitors-before');
        await lock();
        check(`${name}: the clock is there`, await until(clockShown, 5000));
        await sleep(600);
        const during = await pixels(`lock-monitors-${name.replace(/\W+/g, '-')}`);
        const got = difference(before, during, right);
        check(`${name}: the second monitor shows its picture and nothing else`, got.max === 0, JSON.stringify(got));
    };
    wallpaper(picture);
    tell(picture, FOLDER);
    await compare('same wallpaper');
    await checkPrompt('two monitors');
    await unlock();
    // the primary monitor shows a workspace's own wallpaper, the other GNOME's
    mutter.set_boolean('workspaces-only-on-primary', true);
    wallpaper(other);
    await compare('another wallpaper on the primary one');
    check('and the primary one its own', face()._background !== null);
    await unlock();
    mutter.reset('workspaces-only-on-primary');
    wallpaper(picture);

    // --- one is unplugged while locked, then the primary one ---
    await lock();
    await until(clockShown);
    const alive = async name => {
        const used = guard();
        check(`${name}: the clock is there again`, await until(() => clockShown() && face()._content.mapped, 5000) && !used.closed);
        await sleep(600);
        const {x, width} = face()._content;
        const primary = Main.layoutManager.primaryMonitor;
        check(`${name}: on the primary monitor`, x === primary.x && face()._screen === primary && width >= 0, `${x} ${primary.x}`);
        check(`${name}: one picture for each monitor`, layer().get_children().length >= Main.layoutManager.monitors.length);
        await shot(`lock-${name.replace(/\W+/g, '-')}`);
    };
    await use(0);
    await alive('second monitor unplugged');
    await use(0, 1);
    await alive('plugged in again');
    await use(1);
    await alive('first monitor unplugged');
    await checkPrompt('first monitor unplugged');
    await unlock();
}
