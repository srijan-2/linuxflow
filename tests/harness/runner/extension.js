// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (r(), false)));
export const log = (...a) => console.log('SPIKE', ...a);

// A real Wayland client in the headless shell, titled so tests can find it.
function openWindow(title) {
    const launcher = new Gio.SubprocessLauncher();
    launcher.setenv('WAYLAND_DISPLAY', 'spikes-0', true);
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    return launcher.spawnv(['gjs', '-c', `imports.gi.versions.Gtk='4.0';
        const {Gtk, GLib} = imports.gi; Gtk.init();
        const w = new Gtk.Window({title: ${JSON.stringify(title)}, default_width: 600, default_height: 400});
        w.present(); new GLib.MainLoop(null, false).run();`]);
}
const windows = () => global.display.list_all_windows();

let started = false; // the lock screen turns extensions off and on again

export default class Runner {
    enable() {
        if (started)
            return;
        started = true;
        // extensions load asynchronously, so startup-complete may already have fired
        (async () => {
            while (Main.layoutManager._startingUp)
                await sleep(100);
            try {
                const test = await import(`file://${GLib.getenv('SPIKE')}`);
                await test.run({Main, Meta, Shell, Gio, GLib, sleep, log, openWindow, windows});
                log('done');
            } catch (e) {
                log('FAIL test stopped:', e.message, e.stack);
            }
            global.context.terminate();
        })();
    }

    disable() {}
}
