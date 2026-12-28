// SPDX-License-Identifier: GPL-2.0-or-later
// Flow: taking a dragged window to the next workspace at the screen edge (A12).
// run: SIZE=1920x1080
// run: SIZE=1280x720,1920x1080 EXTRA=tiling-assistant@ubuntu.com
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, film, log, pointer, press, shot, sleep, toggle, until} from '../harness/lib.js';
import {active, Client, go, KEY, leftovers, setup, slowly} from './flow/client.js';

export async function run() {
    for (const id of env('EXTRA'))
        await toggle(id);
    const {ext, settings} = await setup();
    const edge = () => ext._modules.get('flow')._parts.get('edge-drag');
    const {monitors, primaryIndex} = Main.layoutManager;
    const screen = monitors[primaryIndex];
    const several = monitors.length > 1;
    const right = screen.x + screen.width - 1;
    const y = 400;
    const one = await (await new Client('One').start()).open('one');
    const where = () => one.get_workspace().index();
    const rect = () => {
        const r = one.get_frame_rect();
        return `${r.x},${r.y},${r.width}x${r.height}`;
    };
    // picks the window up by its title bar and stops in the middle of the screen
    const grab = async () => {
        one.activate(global.get_current_time());
        await sleep(300);
        const r = one.get_frame_rect();
        await pointer.move(r.x + 150, r.y + 18);
        await sleep(100);
        await pointer.button(true);
        await pointer.move(screen.x + 600, y, 15);
        const ok = await until(() => global.display.is_grabbed(), 3000);
        await sleep(200);
        return ok;
    };
    const drop = async () => {
        await pointer.move(screen.x + 500, y, 8);
        await pointer.button(false);
        await sleep(500);
    };

    if (!several) {
        check('a real client can be dragged', await grab());
        check('nothing happens in the middle', !edge()._hint && !edge()._timer);
        let early;
        await slowly(async () => {
            await pointer.move(right, y, 10);
            check('a hint appears at the edge', !!edge()._hint);
            await sleep(100);
            early = edge()._hint?.get_first_child().get_first_child().scale_y;
        });
        check('and grows', early > 0.05 && early < 1, early);
        check('it names the next workspace', edge()._hint?.get_last_child().text === 'Web', edge()._hint?.get_last_child().text);
        await pointer.move(right - 60, y, 4);
        check('leaving early cancels', !edge()._hint && !edge()._timer);
        await sleep(900);
        check('and nothing switches', active() === 0 && where() === 0);

        await pointer.move(right, y, 6);
        await pointer.move(right, y + 40, 4); // along the edge keeps counting
        check('switches after a moment', await until(() => active() === 1, 900), active());
        check('the window comes along, still being dragged', where() === 1 && global.display.is_grabbed(), where());
        await sleep(500);
        await shot('flow-edge-after');
        check('holding on goes one further', await until(() => active() === 2 && where() === 2, 1500), active());
        await pointer.move(screen.x + 700, y, 10);
        await sleep(1300);
        check('away from the edge it stops', active() === 2 && where() === 2, active());
        await pointer.move(right, y, 10);
        await until(() => active() === 3, 1500);
        await sleep(300);
        check('no hint at the last workspace', active() === 3 && !edge()._hint && !edge()._timer);
        await sleep(1300);
        check('and it stays', active() === 3);
        await pointer.move(screen.x, y, 10);
        check('the left edge goes back', await until(() => active() === 2 && where() === 2, 1500), active());
        await drop();
        check('it lies where it was dropped', !one.get_maximized() && where() === 2 && !global.display.is_grabbed(), rect());

        // tiling: released before the switch it tiles as always, released after it tiles there
        await go(0);
        one.change_workspace_by_index(0, false);
        await grab();
        await pointer.move(right, y, 10);
        await sleep(200);
        await pointer.button(false);
        await sleep(900);
        const area = Main.layoutManager.getWorkAreaForMonitor(primaryIndex);
        const half = () => Math.abs(one.get_frame_rect().width - area.width / 2) < 12;
        check('let go early, GNOME tiles it here', active() === 0 && half(), `${active()} ${rect()}`);
        await grab();
        await pointer.move(right, y, 10);
        await until(() => active() === 1, 1500);
        await pointer.button(false);
        await sleep(900);
        check('let go after the switch, it tiles there', active() === 1 && where() === 1 && half(), `${active()} ${where()} ${rect()}`);
        check('nothing left running', !edge()._timer && !edge()._hint);

        // other ways to move windows, other windows
        one.unmaximize(3);
        await sleep(300);
        one.stick();
        await grab();
        await pointer.move(right, y, 10);
        await sleep(900);
        check('a pinned window does not switch', active() === 1);
        await drop();
        one.unstick();
        one.change_workspace_by_index(1, false);

        // turned off in the middle
        await grab();
        await pointer.move(right, y, 10);
        await sleep(200);
        ext._settings.set_boolean('module-flow', false);
        await sleep(900);
        check('off in the middle: no switch, the drag goes on', active() === 1 && global.display.is_grabbed(), active());
        ext._settings.set_boolean('module-flow', true);
        await drop();
        settings.set_boolean('edge-drag', false);
        await grab();
        await pointer.move(right, y, 10);
        await sleep(1000);
        check('the switch in the settings works', active() === 1);
        settings.set_boolean('edge-drag', true);
        await drop();

        // looks
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        await go(0);
        one.change_workspace_by_index(0, false);
        await grab();
        await pointer.move(right, y, 10);
        await sleep(250);
        await shot('flow-edge-dark');
        await pointer.move(screen.x + 600, y, 5);
        await film('flow-edge', async () => {
            await pointer.move(right, y, 10);
        }, {slow: 12, ms: 170});
        await drop();
        await go(0);
        one.change_workspace_by_index(0, false);
        iface.set_string('color-scheme', 'prefer-light');
        await sleep(500);
        await grab();
        await pointer.move(right, y, 10);
        await sleep(250);
        await shot('flow-edge-light');
        await drop();
        iface.set_boolean('enable-animations', false);
        await go(0);
        one.change_workspace_by_index(0, false);
        await grab();
        await pointer.move(right, y, 10);
        await sleep(300);
        check('animations off: not sooner', active() === 0 && edge()._hint);
        check('animations off: it switches too', await until(() => active() === 1 && where() === 1, 1000));
        await drop();
        const left = await leftovers(ext, 20);
        check('20 times on and off leaves nothing', left === '', left);
        return;
    }

    // Two monitors, Tiling Assistant: the primary's inner edge leads to the other monitor, not to a workspace
    log(`monitors ${monitors.map(m => `${m.x},${m.y} ${m.width}x${m.height}`).join(' | ')}, primary ${primaryIndex}`);
    check('a real client can be dragged', await grab());
    await pointer.move(right, y, 10);
    await sleep(900);
    check('the edge towards another monitor does nothing', active() === 0 && !edge()._hint, active());
    await go(1);
    await sleep(300);
    one.change_workspace_by_index(1, false);
    await pointer.move(screen.x, y, 10);
    await sleep(150);
    await shot('flow-edge-tiling-assistant');
    check('the outer edge switches with Tiling Assistant on', await until(() => active() === 0 && where() === 0, 1500), `${active()} ${where()}`);
    await sleep(300);
    await pointer.button(false);
    await sleep(1200);
    log(`note: released at the edge with Tiling Assistant: ${rect()} tiled=${!!one.isTiled} workspace ${where()}`);
    check('Tiling Assistant tiles it on the new workspace', one.isTiled && where() === 0, `${one.isTiled} ${where()}`);
    await press(Clutter.KEY_Escape);
    await press(...KEY.recent);
}
