// Widgets next to Ubuntu's desktop icons (ding): the icons keep their clicks, and ding's see-through window does not count as covering.
// run: GLASS=0 MODE=ubuntu
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, sleep, toggle, until} from '../harness/lib.js';
import {cardsModule, mod, start} from './widgets.js';

export async function run() {
    Main.overview.hide();
    await toggle('ding@rastersoft.com');
    GLib.mkdir_with_parents(`${GLib.get_home_dir()}/Desktop/A folder`, 0o700);
    await sleep(2500);
    const ext = await start();
    const w = mod(ext);
    const {timers} = await cardsModule(ext);
    const ding = () => global.get_window_actors().find(a => a.meta_window.customJS_ding || a.meta_window.title?.startsWith('@!'));
    const names = () => global.display.list_all_windows().map(w => `${w.title}|${w.window_type}|${w.skip_taskbar}|${w.customJS_ding}`).join(' ; ');
    if (!await until(() => !!ding(), 15000)) {
        // shortcut: the headless Shell shows no ding window (its process starts, but no window comes), so the part
        // about its window is not tested nested; do better with a real session
        log('SKIPPED: ding shows no window here:', names());
        check('widgets run beside ding', [...w.cards.values()].every(c => c.seen));
        await toggle('ding@rastersoft.com', false);
        return;
    }
    check('ding is not counted as a window that hides widgets', w._frames().length === 0 && [...w.cards.values()].every(c => c.seen) && timers.size >= 2, `${w._frames().length} ${timers.size}`);
    const clock = w.cards.get('clock');
    const at = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, clock.actor.x + 20, clock.actor.y + 20);
    log('what takes a click on a widget with ding running', at?.constructor.name);
    check('a click over a widget goes to ding (its icons keep their clicks, widgets never take them)', !w.root.contains(at), at?.constructor.name);
    const order = Main.layoutManager._backgroundGroup.get_parent().get_children();
    check('the widgets are below ding\'s window', order.indexOf(Main.layoutManager._backgroundGroup) < order.indexOf(ding()));
    await toggle('ding@rastersoft.com', false);
    await sleep(1500);
}
