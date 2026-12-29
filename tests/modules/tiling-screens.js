// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling on two screens, a small one, with a panel and a dock, and together with Flow's edge drag.
// run: SIZE=1920x1080,1280x720 MODULES=flow
// run: SIZE=1280x720 EXTRA=ubuntu-dock@ubuntu.com
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, log, pointer, shot, sleep, toggle, until} from '../harness/lib.js';
import {Apps, carry, drop, focus, rect, setup, tap} from './tiling/client.js';

export async function run() {
    for (const id of env('EXTRA'))
        await toggle(id);
    await sleep(500);
    const {settings, tiling} = await setup({'side-by-side': false}, ...env('MODULES'));
    const {monitors, primaryIndex} = Main.layoutManager;
    const app = await new Apps('Tiles').start();
    const [a, b] = [await app.open('A'), await app.open('B')];
    const tiles = () => tiling()._tiles;
    const ws = global.workspace_manager;

    if (monitors.length === 1) {
        const m = monitors[0];
        const area = Main.layoutManager.getWorkAreaForMonitor(0);
        log(`work area ${area.x},${area.y} ${area.width}x${area.height}`);
        check('there is a dock', area.width < m.width || area.height < m.height - Main.panel.height, `${area.width}x${area.height}`);
        await carry(a, m.x + 1, 400); // on the dock
        check('the edge is found through the dock', tiling()._drag._target?.name === 'left', tiling()._drag._target?.name);
        await sleep(300);
        await shot('tiling-small-target');
        await drop();
        const half = Math.round(area.width / 2);
        check('beside the dock, not under it', rect(a) === `${area.x + 8},${area.y + 8} ${half - 12}x${area.height - 16}`, rect(a));
        settings.set_boolean('side-by-side', true);
        await tap('Left');
        await tap('Left');
        await sleep(400);
        await shot('tiling-small-chooser');
        await pointer.click(...pointer.center(tiling()._chooser._cards[0]));
        await sleep(900);
        check('the rest of a small screen', rect(b).startsWith(`${area.x + half + 4},`), rect(b));
        await shot('tiling-small');
        const dock = Main.extensionManager.lookup(env('EXTRA')[0]);
        void dock;
        await toggle(env('EXTRA')[0], false); // the work area grows
        await sleep(900);
        check('the dock goes: tiles fill the space', a.get_frame_rect().x === 8 && b.get_frame_rect().x + b.get_frame_rect().width === m.width - 8 &&
            b.get_frame_rect().x - a.get_frame_rect().x - a.get_frame_rect().width === 8, `${rect(a)} ${rect(b)}`);
        return;
    }

    const [m, n] = [monitors[primaryIndex], monitors[1 - primaryIndex]];
    const [am, an] = [primaryIndex, 1 - primaryIndex].map(i => Main.layoutManager.getWorkAreaForMonitor(i));
    log(`first ${m.x},${m.y} ${m.width}x${m.height}, second ${n.x},${n.y} ${n.width}x${n.height}`);
    // the edge between two screens
    await carry(a, m.x + m.width - 2, 400, {steps: 4});
    check('passing the edge between screens shows nothing yet', !tiling()._drag._target);
    check('waiting there does', await until(() => tiling()._drag._target?.name === 'right', 1000));
    await pointer.move(n.x + 600, 300, 4);
    check('and moving on takes it away', !tiling()._drag._target);
    await pointer.move(n.x + n.width - 1, 300, 6);
    await sleep(300);
    check('the outer edge of the second screen', tiling()._drag._target?.name === 'right' && tiling()._drag._target.index === n.index, tiling()._drag._target?.name);
    await shot('tiling-second-screen');
    await drop();
    const half = an.width / 2;
    check('tiled there', rect(a) === `${an.x + half + 4},${an.y + 8} ${half - 12}x${an.height - 16}`, rect(a));
    await tap('Down');
    check('and back to its size on that screen', a.get_frame_rect().width === 600 && a.get_monitor() === n.index, rect(a));
    await tap('Left');
    b.move_to_monitor(n.index);
    await sleep(500);
    await focus(b);
    await tap('Right');
    check('neighbours on a screen without workspaces', tiles().group(a)?.size === 2, `${a.is_on_all_workspaces()} ${tiles().group(a)?.size}`);

    // Mutter takes it to the other screen (Shift+Super+arrow)
    b.move_to_monitor(m.index);
    await sleep(900);
    check('moved to the other screen: the same half there', rect(b) === `${am.x + am.width / 2 + 4},${am.y + 8} ${am.width / 2 - 12}x${am.height - 16}`, rect(b));
    check('and out of the old group', !tiles().group(a));

    // with Flow: waiting at the outer edge changes the workspace, letting go before tiles
    if (ws.n_workspaces < 2)
        ws.append_new_workspace(false, 0);
    await tap('Down');
    await sleep(300);
    const outer = m.x < n.x ? m.x : m.x + m.width - 1; // the first workspace is left, so go there from the second
    const second = ws.get_workspace_by_index(1);
    if (outer === m.x) {
        b.change_workspace(second);
        second.activate_with_focus(b, global.get_current_time());
        await sleep(700);
    }
    const from = ws.get_active_workspace_index();
    await carry(b, outer, 500, {steps: 6});
    await pointer.button(false);
    await sleep(900);
    check('Flow: let go early, it is a tile here', tiles().isShown(b) && ws.get_active_workspace_index() === from, rect(b));
    await carry(b, 800, 500);
    await pointer.move(outer, 500, 6);
    check('Flow: waiting goes to the next workspace', await until(() => ws.get_active_workspace_index() !== from, 2000));
    await sleep(500);
    await shot('tiling-with-flow');
    await drop();
    check('and letting go there tiles there', tiles().isShown(b) && b.get_workspace().index() !== from && b.get_frame_rect().width === am.width / 2 - 12,
        `${rect(b)} ${b.get_workspace().index()}`);
}
