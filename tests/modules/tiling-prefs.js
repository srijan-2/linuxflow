// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling's preferences while Tiling Assistant runs: they say so, and the switch there, clicked, hands tiling over (G8).
// run: SIZE=1280x960 EXTRA=tiling-assistant@ubuntu.com
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, pointer, shot, sleep, toggle, until} from '../harness/lib.js';
import {setup} from './tiling/client.js';

export async function run({windows}) {
    const [other] = env('EXTRA');
    await toggle(other);
    const {ext, settings, tiling} = await setup();
    const client = Gio.File.new_for_uri(import.meta.url).resolve_relative_path('../../harness/prefs-client.js');
    const process = Gio.Subprocess.new(['env', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland',
        'GI_TYPELIB_PATH=/usr/lib/gnome-shell/girepository-1.0', 'LD_LIBRARY_PATH=/usr/lib/gnome-shell', 'gjs', '-m', client.get_path(), ext.path, 'Tiling'], Gio.SubprocessFlags.NONE);
    check('the page opens', await until(() => windows()[0]?.title === 'page Tiling', 60000));
    await sleep(700);
    await shot('tiling-prefs-taken');
    const frame = windows()[0].get_frame_rect();
    await pointer.move(frame.x + frame.width / 2 - 40, frame.y + 190);
    await pointer.click(frame.x + frame.width / 2, frame.y + 190); // the row under the heading
    check('a click there turns the other off', await until(() => Main.extensionManager.lookup(other).state === 2, 2000) &&
        settings.get_boolean('replace-tiling-assistant'));
    check('and Spaces tiles', await until(() => !!tiling()?._drag, 2000));
    await sleep(800); // the page hears of it over D-Bus
    await shot('tiling-prefs-paused');
    process.force_exit();
    await until(() => !windows().length);
}
