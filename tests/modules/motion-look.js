// SPDX-License-Identifier: GPL-2.0-or-later
// Motion on a small screen, with high contrast and large text, with the modules that touch the same things.
// run: SIZE=1280x720
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, press, shot, sleep, spaces, until} from '../harness/lib.js';

export async function run({openWindow, windows}) {
    const ext = await spaces('motion', 'flow', 'glass');
    check('all three start', ext._modules.errors.size === 0, [...ext._modules.errors.keys()]);
    const st = St.Settings.get();
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
    const {menu} = Main.panel.statusArea.quickSettings;
    const controller = Main.wm._workspaceAnimation;
    Main.overview.hide();
    openWindow('a');
    openWindow('b');
    await until(() => windows().length === 2);
    await sleep(1000);
    const [a, b] = windows();
    b.change_workspace_by_index(1, true);
    a.activate(global.get_current_time());

    const looks = {
        light: () => iface.set_string('color-scheme', 'prefer-light'),
        dark: () => iface.set_string('color-scheme', 'prefer-dark'),
        contrast: () => a11y.set_boolean('high-contrast', true),
        'large-text': () => {
            a11y.set_boolean('high-contrast', false);
            iface.set_double('text-scaling-factor', 1.5);
        },
    };
    for (const [look, set] of Object.entries(looks)) {
        set();
        await sleep(600);
        const actor = a.get_compositor_private();

        await until(() => global.display.focus_window === a); // takes up to 700 ms, also without Spaces
        st.slow_down_factor = 60;
        await press(Clutter.KEY_Super_L, Clutter.KEY_h);
        check(`${look}: Super+H minimises with the ribbon`, await until(() => Main.wm._minimizing.has(actor), 3000),
            `focus ${global.display.focus_window?.title}, minimised ${a.minimized}, animations ${st.enable_animations}`);
        await sleep(700);
        await shot(`motion-look-minimise-${look}`);
        st.slow_down_factor = 1;
        await until(() => !Main.wm._minimizing.size, 60000);
        a.unminimize();
        a.activate(global.get_current_time());
        await sleep(800);
        check(`${look}: back whole`, actor.visible && actor.opacity === 255 && actor.scale_x === 1);

        st.slow_down_factor = 60;
        await press(Clutter.KEY_Super_L, Clutter.KEY_Page_Down);
        await until(() => controller._switchData, 3000);
        await sleep(700);
        await shot(`motion-look-switch-${look}`);
        st.slow_down_factor = 1;
        check(`${look}: the keyboard switch ends`, await until(() => !controller._switchData, 60000));
        check(`${look}: and arrives`, global.workspace_manager.get_active_workspace_index() === 1);
        await press(Clutter.KEY_Super_L, Clutter.KEY_Page_Up);
        await until(() => !controller._switchData, 60000);

        menu.open(PopupAnimation.FULL);
        await sleep(600);
        const box = menu._boxPointer;
        check(`${look}: the menu is whole`, box.visible && box.opacity === 255 && box.scale_x === 1 && box.translation_y === 0,
            `${box.visible} ${box.opacity} ${box.scale_x} ${box.translation_y}`);
        await shot(`motion-look-menu-${look}`);
        menu.close(PopupAnimation.FULL);
        check(`${look}: and gone again`, await until(() => !box.visible, 3000));
        await sleep(300);
    }
}
