// SPDX-License-Identifier: GPL-2.0-or-later
// Motion, to look at: a contact sheet of each animation, and what a frame costs next to GNOME's own.
// run: SIZE=1920x1080
import Clutter from 'gi://Clutter';
import Mtk from 'gi://Mtk';
import Gio from 'gi://Gio';
import St from 'gi://St';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, film, frameTimes, log, press, sleep, spaces, until} from '../harness/lib.js';

// Headless frames advance the clock by 16 ms however short they are, so it takes this much to get twelve pictures.
const record = (name, run, ms = 420) => film(`motion-${name}`, run, {slow: 230, ms: ms / 14});

// a window with something in it, or stretching and text would not show
function client() {
    const launcher = new Gio.SubprocessLauncher();
    launcher.setenv('WAYLAND_DISPLAY', 'spikes-0', true);
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    launcher.spawnv(['gjs', '-c', `imports.gi.versions.Gtk='4.0';
        const {Gtk, GLib} = imports.gi; Gtk.init();
        const text = new Gtk.TextView({left_margin: 16, top_margin: 12});
        text.buffer.text = Array.from({length: 60}, (_, i) => i + '  The quick brown fox jumps over the lazy dog').join('\\n');
        const list = new Gtk.ListBox({width_request: 180, css_classes: ['navigation-sidebar']});
        for (const n of ['Inbox', 'Drafts', 'Sent', 'Archive']) list.append(new Gtk.Label({label: n, xalign: 0, margin_top: 8, margin_bottom: 8}));
        const box = new Gtk.Box(); box.append(list);
        box.append(new Gtk.ScrolledWindow({child: text, hexpand: true}));
        const w = new Gtk.Window({title: 'text', default_width: 760, default_height: 520, child: box});
        w.present(); new GLib.MainLoop(null, false).run();`]);
}

export async function run({openWindow, windows}) {
    const ext = await spaces('motion');
    const settings = ext.getSettings('org.gnome.shell.extensions.spaces.motion');
    const st = St.Settings.get();
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    const ws = global.workspace_manager;
    const go = i => ws.get_workspace_by_index(i).activate(global.get_current_time());
    while (ws.n_workspaces < 3)
        ws.append_new_workspace(false, global.get_current_time());
    const quiet = async () => {
        st.slow_down_factor = 1;
        // a slowed switch goes on slowly, and GNOME trips over windows that change during one
        await until(() => !Main.wm._workspaceAnimation._switchData, 60000);
        await sleep(900);
    };

    await record('open', async () => {
        client();
        await until(() => Main.wm._mapping.size);
    }, 480);
    await until(() => windows().length === 1 && windows()[0].get_compositor_private()?.visible);
    await sleep(1500);
    const a = windows()[0];
    a.move_frame(true, 700, 330);
    await quiet();

    await record('minimise', () => a.minimize(), 480);
    await quiet();
    await record('restore', () => a.unminimize(), 620);
    await quiet();
    a.maximize(3);
    await quiet();
    a.set_icon_geometry(new Mtk.Rectangle({x: 1300, y: 1020, width: 48, height: 48}));
    await record('minimise-maximised-dock', () => a.minimize(), 480);
    await quiet();
    a.unminimize();
    a.set_icon_geometry(new Mtk.Rectangle());
    await quiet();
    await record('unmaximise', () => a.unmaximize(3), 500);
    await quiet();
    await record('maximise', () => a.maximize(3), 300);
    await quiet();
    a.change_workspace_by_index(1, false);
    openWindow('b');
    await until(() => windows().length === 2);
    await sleep(1000);
    const b = windows().find(w => w !== a);
    b.move_frame(true, 200, 200);
    await quiet();
    await record('switch', () => go(1), 900);
    await quiet();
    a.unmaximize(3);
    b.change_workspace_by_index(1, false);
    await quiet();
    await record('desktop', () => press(Clutter.KEY_Super_L, Clutter.KEY_d), 260);
    await quiet();
    press(Clutter.KEY_Super_L, Clutter.KEY_d);
    await quiet();
    const {menu} = Main.panel.statusArea.quickSettings;
    await record('menu', () => menu.open(PopupAnimation.FULL), 160);
    await quiet();
    menu.close(PopupAnimation.FULL);
    await quiet();
    const note = Main.notify('Spaces', 'A notification');
    await record('notification', () => note, 260);
    await quiet();
    await record('close', () => b.delete(global.get_current_time()), 200);
    await quiet();

    // cost of a frame: maximised window on a 1920x1080 monitor
    a.maximize(3);
    await quiet();
    const measure = async (label, start, end) => {
        const runs = [];
        for (let i = 0; i < 3; i++) {
            await quiet();
            st.slow_down_factor = 12;
            runs.push(await frameTimes(async () => {
                start();
                await sleep(80); // over the start, which waits for the client
                await until(() => !Main.wm._minimizing.size && !Main.wm._workspaceAnimation._switchData, 8000);
            }));
            st.slow_down_factor = 1;
            end();
        }
        const best = runs.reduce((x, y) => y.median < x.median ? y : x); // other programs only ever add time
        log(`frame cost ${label}: median ${best.median.toFixed(2)} ms, 95 % ${best.p95.toFixed(2)} ms, ${best.frames} frames`);
        return best.median;
    };
    for (const style of ['gnome', 'scale', 'ribbon']) {
        settings.set_string('minimise', style);
        const cost = await measure(`minimise ${style}`, () => a.minimize(), () => a.unminimize());
        check(`${style} stays under 8 ms`, cost < 8, cost);
    }
    settings.reset('minimise');
    await quiet();
    for (const on of [false, true]) {
        settings.set_boolean('workspaces', on);
        const cost = await measure(`workspace switch ${on ? 'with depth' : 'gnome'}`, () => go(0), () => go(1));
        check('stays under 8 ms', cost < 8, cost);
    }
}
