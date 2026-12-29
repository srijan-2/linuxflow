// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling with large text on a small screen, where next to nothing is left beside a stubborn window (G3).
// run: SIZE=1280x720
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, pointer, press, sleep} from '../harness/lib.js';
import {Apps, focus, setup, tap} from './tiling/client.js';

export async function run() {
    const {tiling} = await setup({'side-by-side': true});
    const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const app = await new Apps('Tiles').start();
    const other = await app.open('Other', '500x300');
    const covers = () => Main.layoutManager.uiGroup.get_children()
        .filter(a => a.reactive && a.visible && a.width >= global.stage.width && a.height >= global.stage.height).length;
    const before = covers();
    const area = Main.layoutManager.getWorkAreaForMonitor(0);
    let offered = 0, refused = 0;
    for (const text of [1, 1.25, 1.5]) {
        desktop.set_double('text-scaling-factor', text);
        await sleep(500);
        for (const share of [0.6, 0.7, 0.785, 0.805]) { // what the window insists on
            const height = Math.round(area.height * share - 12);
            const name = `Tall ${text} ${share}`;
            const tall = await app.open(name, `600x${height}`, `min=400x${height - 46}`);
            await focus(tall);
            await tap('tile-top');
            await sleep(1500);
            const {open} = tiling()._chooser;
            open ? offered++ : refused++;
            check(`${name}: an offer is a real one, or there is none`, covers() === before + (open ? 1 : 0) && (Main.modalCount > 0) === open);
            await press(Clutter.KEY_Escape);
            await sleep(500);
            check(`${name}: nothing lies over the desktop after Escape`, covers() === before && !Main.modalCount, covers());
            await focus(other);
            other.move_frame(true, 700, 60);
            await sleep(300);
            await pointer.click(200, 300);
            await sleep(200);
            check(`${name}: the mouse reaches windows`, global.display.focus_window === tall, global.display.focus_window?.title);
            app.tell('close', name);
            await sleep(400);
        }
    }
    check('both kinds were seen', offered > 0 && refused > 0, `${offered} ${refused}`);
    desktop.reset('text-scaling-factor');
    app.quit();
}
