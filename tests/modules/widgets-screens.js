// SPDX-License-Identifier: GPL-2.0-or-later
// Widgets when the main screen goes, also in edit mode, and while GNOME slides from one workspace to the next.
// run: SIZE=1920x1080,1280x720
// run: SIZE=1920x1080,1280x720 GLASS=1
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, shot, sleep, until} from '../harness/lib.js';
import {connectors, plug} from './monitors/displays.js';
import {mod, prefix, start} from './widgets.js';

const manager = global.workspace_manager;

export async function run() {
    Main.overview.hide();
    const ext = await start();
    const w = mod(ext);
    const [first, second] = await connectors();
    const inside = () => {
        const {x, y, width, height} = Main.layoutManager.primaryMonitor;
        return [...w.cards.values()].every(({actor: a}) => a.x >= x && a.y >= y && a.x + a.width <= x + width && a.y + a.height <= y + height);
    };

    // --- the main screen goes while its widgets are edited
    await plug({[first]: 0, [second]: {x: 1920, primary: true}});
    await until(() => Main.layoutManager.primaryMonitor.x === 1920, 5000);
    await sleep(1000);
    check('on the main screen, wherever that is', inside());
    w.edit();
    check('edit mode there', await until(() => w._edit.active, 2000));
    await sleep(300);
    await plug({[first]: 0});
    check('that screen goes: edit mode ends and nothing is held', await until(() => !w._edit.active && Main.modalCount === 0, 5000));
    await sleep(1000);
    check('the widgets are on the one that is left', inside() && [...w.cards.values()].every(c => c.seen) &&
        w.root.get_parent() === Main.layoutManager._backgroundGroup);
    w.edit();
    await sleep(500);
    const {_finish: done} = w._edit;
    const [x, y] = done.get_transformed_position();
    check('and can be edited there', x > 0 && x < 1920 && y > 0 && y < 1080, `${x} ${y}`);
    w._edit.stop();
    await plug({[first]: 0, [second]: 1920});
    await sleep(1500);

    // --- between workspaces
    if (manager.n_workspaces < 2)
        manager.append_new_workspace(false, global.get_current_time());
    const slides = [];
    const watch = Main.uiGroup.connect('child-added', (_, actor) => actor._workspaceGroups && slides.push(actor));
    const slow = 10;
    const settings = St.Settings.get(), {slow_down_factor: usual} = settings;
    settings.slow_down_factor = slow;
    Main.wm.actionMoveWorkspace(manager.get_workspace_by_index(1));
    await sleep(700);
    const clones = slides.map(s => s._workspaceGroups.map(g => g._background.get_children().filter(c => c.source === w.root).length));
    const main = slides.findIndex(s => s.index === Main.layoutManager.primaryIndex);
    check('while workspaces slide, each picture on the main screen has the widgets, no other has',
        main >= 0 && clones.every((list, i) => list.every(n => n === (i === main ? 1 : 0))), JSON.stringify(clones));
    await shot(`${prefix}-sliding`);
    settings.slow_down_factor = usual;
    Main.uiGroup.disconnect(watch);
    await sleep(slow * 300);
    check('and afterwards they are where they were', inside() && [...w.cards.values()].every(c => c.seen));
    manager.get_workspace_by_index(0).activate(global.get_current_time());
    await sleep(500);
}
