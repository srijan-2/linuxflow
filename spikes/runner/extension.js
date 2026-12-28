import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (r(), false)));
export const log = (...a) => console.log('SPIKE', ...a);

// A real Wayland client in the headless shell, titled so spikes can find it.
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

export default class Runner {
    enable() {
        // extensions load asynchronously, so startup-complete may already have fired
        (async () => {
            while (Main.layoutManager._startingUp)
                await sleep(100);
            try {
                const spike = await import(`file://${GLib.getenv('SPIKE')}`);
                await spike.run({Main, Meta, Shell, Gio, GLib, sleep, log, openWindow, windows});
                log('done');
            } catch (e) {
                log('FAILED', e.message, e.stack);
            }
            global.context.terminate();
        })();
    }
    disable() {}
}
