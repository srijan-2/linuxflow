// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling when screens come and go, on workspaces out of sight, over a screen lock, and with windows that are pinned or
// go fullscreen. Mutter ends the whole Shell when it is asked about a screen that is gone, so not finishing is a failure.
// run: SIZE=1920x1080,1280x720
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, sleep, until} from '../harness/lib.js';
import {connectors, plug} from './monitors/displays.js';
import {Apps, carry, drop, focus, rect, setup, tap} from './tiling/client.js';

const LEFT = [0, 0, 0.5, 1], RIGHT = [0.5, 0, 1, 1];
const manager = global.workspace_manager;

export async function run() {
    const {ext, settings, tiling} = await setup({'side-by-side': false}, 'flow');
    const tiles = () => tiling()._tiles;
    const [first, second] = await connectors();
    const both = {[first]: 0, [second]: 1920}, large = {[first]: 0}, small = {[second]: 0};
    const layout = async wanted => {
        await plug(wanted);
        await sleep(3500); // longer than an app has to answer
    };
    while (manager.n_workspaces < 3)
        manager.append_new_workspace(false, global.get_current_time());
    const go = async i => {
        manager.get_workspace_by_index(i).activate(global.get_current_time());
        await sleep(1500);
    };
    const app = await new Apps('Tiles').start();
    const w = {};
    for (const [name, size] of [['A', '600x400'], ['B', '600x400'], ['C', '500x300'], ['D', '500x300']])
        w[name] = await app.open(name, size);

    const group = name => [...tiles().group(w[name]) ?? []].map(x => x.title).sort().join('');
    const say = () => Object.entries(w).map(([n, x]) => `${n}@${x.get_monitor()} ${rect(x)} ${group(n)}`).join(' | ');
    const onScreen = () => Object.values(w).every(x => {
        const r = x.get_frame_rect(), area = Main.layoutManager.getWorkAreaForMonitor(x.get_monitor());
        return r.width > 200 && r.x >= area.x && r.y >= area.y && r.x + r.width <= area.x + area.width && r.y + r.height <= area.y + area.height;
    });
    const sideBySide = (a, b) => {
        const [l, r] = [w[a].get_frame_rect(), w[b].get_frame_rect()];
        return l.y === r.y && l.height === r.height && r.x - l.x - l.width === settings.get_int('gap') && l.width === r.width;
    };
    const pair = async (a, b, monitor) => {
        for (const [name, edges] of [[a, LEFT], [b, RIGHT]]) {
            if (tiles().get(w[name]))
                tiles().untile(w[name]);
            if (w[name].get_monitor() !== monitor)
                w[name].move_to_monitor(monitor);
            await sleep(400);
            tiles().tile(w[name], edges);
            await sleep(700);
        }
    };
    const start = async () => {
        await pair('A', 'B', 0);
        await pair('C', 'D', 1);
        await sleep(800);
    };
    const lock = async meanwhile => {
        Main.sessionMode.pushMode('unlock-dialog');
        await until(() => !ext._modules, 5000);
        await meanwhile();
        Main.sessionMode.popMode('unlock-dialog');
        await until(() => tiling(), 5000);
        await sleep(3000);
    };

    // --- a screen goes and comes back
    await start();
    check('a pair on each screen', group('A') === 'AB' && group('C') === 'CD' && sideBySide('A', 'B') && sideBySide('C', 'D'), say());
    await layout(large);
    check('the second screen is gone: the Shell is not, and all windows are in view', onScreen(), say());
    await layout(both);
    check('it is back, and so are both pairs', group('A') === 'AB' && group('C') === 'CD' && sideBySide('A', 'B') &&
        sideBySide('C', 'D') && w.C.get_monitor() === 1 && w.A.get_monitor() === 0, say());
    await layout(small);
    check('without the main screen', onScreen(), say());
    await layout(both);

    // --- the same while the screen is locked
    await start();
    await lock(() => layout(large));
    check('gone during a lock: all windows in view', onScreen() && w.C.get_monitor() === 0, say());
    check('and tiles know their screen', tiles().tiled.every(x => tiles().get(x).monitor === x.get_monitor()));
    await layout(both);
    tiles().untile(w.D);
    await pair('A', 'B', 0);
    w.C.move_to_monitor(1);
    await sleep(500);
    tiles().tile(w.C, LEFT);
    await sleep(900);
    await lock(() => layout(large)); // one tile alone
    check('a single tile, too', onScreen(), say());
    await layout(both);

    // --- in the hand while its screen goes
    tiles().untile(w.C);
    w.C.move_to_monitor(1);
    await sleep(500);
    await carry(w.C, 1920 + 1278, 400);
    await plug(large);
    await sleep(50);
    await drop();
    await sleep(2000);
    const dropped = w.C.get_frame_rect();
    check('a window in the hand stays reachable', dropped.x < 1820 && dropped.x + dropped.width > 100 && dropped.y >= 0 && dropped.y < 1000, rect(w.C));
    await layout(both);
    tiles().untile(w.C);

    // --- on a workspace out of sight, where apps do not answer
    await pair('A', 'B', 0);
    await sleep(1500);
    await go(1);
    for (const gap of [12, 16, 4]) {
        settings.set_int('gap', gap);
        await sleep(3000);
    }
    await go(0);
    check('another gap three times while out of sight', group('A') === 'AB' && sideBySide('A', 'B'), say());
    settings.reset('gap');
    await sleep(1200);
    await go(1);
    await layout(small);
    await layout(both);
    await go(0);
    await sleep(1500);
    check('screens come and go while out of sight', group('A') === 'AB' && sideBySide('A', 'B') && onScreen(), say());

    // --- pinned, or away for a while
    w.B.stick();
    await sleep(500);
    check('pinned: out of the group', !group('A') && !group('B'));
    await go(1);
    w.B.minimize();
    await sleep(700);
    check('minimising it elsewhere leaves the other alone', !w.A.minimized);
    w.B.unminimize();
    await go(0);
    w.B.unstick();
    await sleep(700);
    check('no longer pinned: together again', group('A') === 'AB', say());

    const flow = ext.getSettings('org.gnome.shell.extensions.spaces.flow');
    flow.set_boolean('fullscreen-workspaces', true);
    app.tell('fullscreen', 'B');
    check('fullscreen goes to a workspace of its own', await until(() => w.B.get_workspace() !== w.A.get_workspace(), 5000));
    await sleep(1500);
    app.tell('unfullscreen', 'B');
    await until(() => w.B.get_workspace() === w.A.get_workspace(), 5000);
    await sleep(1500);
    check('and is back in its group', group('A') === 'AB' && sideBySide('A', 'B') && tiling()._edges._handles.size === 1, say());
    flow.set_boolean('fullscreen-workspaces', false);
    tiles().leaveGroup(w.B);
    w.B.change_workspace(manager.get_workspace_by_index(1));
    await sleep(300);
    w.B.change_workspace(manager.get_workspace_by_index(0));
    await sleep(500);
    check('taken out by the user, it stays out', !group('A') && !group('B'));

    // --- "Middle of the screen" for a maximised window
    tiles().untile(w.A);
    await focus(w.A);
    w.A.move_resize_frame(true, 500, 300, 600, 400);
    await sleep(600);
    w.A.maximize(3);
    await sleep(900);
    await tap('center-window');
    await sleep(600);
    const {x, width, height} = w.A.get_frame_rect();
    check('from maximised to the middle', x === 660 && width === 600 && height === 400, rect(w.A));

    // --- the user turns GNOME's own edge tiling on meanwhile
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    ext._settings.set_boolean('module-tiling', false);
    await sleep(500);
    mutter.set_boolean('edge-tiling', false);
    ext._settings.set_boolean('module-tiling', true);
    await sleep(500);
    mutter.set_boolean('edge-tiling', true);
    ext._settings.set_boolean('module-tiling', false);
    await sleep(500);
    check('edge tiling turned on meanwhile stays on', mutter.get_boolean('edge-tiling'));
    mutter.reset('edge-tiling');
    app.quit();
}
