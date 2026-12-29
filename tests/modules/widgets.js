// Widgets: start, first look, the pointer, the layout on another screen size, and J6: nothing runs for what nobody sees.
// run: GLASS=0
// run: GLASS=1
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, log, shot, sleep, SPACES, spaces, until} from '../harness/lib.js';

export const prefix = `widgets${env('GLASS')[0] === '1' ? '-glass' : ''}`;
export const mod = ext => ext._modules.get('widgets');
export const sources = () => GLib.getenv('X') ?? '';

// Spaces with Widgets (and Glass when asked); `layout` is stored first when given
export async function start({layout, more = [], settings = {}} = {}) {
    const ext = await spaces('widgets', ...env('GLASS')[0] === '1' ? ['glass'] : [], ...more);
    const s = ext._modules.get('widgets')?._settings;
    check('widgets start', !ext._modules.errors.size && mod(ext), JSON.stringify([...ext._modules.errors]));
    if (layout || Object.keys(settings).length) {
        if (layout)
            s.set_string('layout', JSON.stringify(layout));
        for (const [key, value] of Object.entries(settings))
            s[typeof value === 'boolean' ? 'set_boolean' : 'set_string'](key, value);
        await sleep(300);
    }
    await sleep(500);
    return ext;
}

export const cardsModule = ext => import(ext.dir.get_child('modules/widgets/card.js').get_uri());

// counts how often an actor is really painted
class Paints extends Clutter.Effect {
    static {
        GObject.registerClass(this);
    }

    count = 0;

    vfunc_paint_node() {
        this.count++;
    }
}

const entry = (kind, corner, col, row, size = 'small') => ({kind, size, corner, col, row});

export async function run({openWindow, windows}) {
    Main.overview.hide();
    const ext = await start();
    const w = mod(ext);
    const {timers} = await cardsModule(ext);
    check('first start shows clock and calendar only', [...w.cards.keys()].join() === 'clock,calendar', [...w.cards.keys()]);
    check('they are seen', [...w.cards.values()].every(c => c.seen && c.actor.visible));
    check('above the wallpaper, below the windows: last in the background group',
        w.root.get_parent() === Main.layoutManager._backgroundGroup && Main.layoutManager._backgroundGroup.get_last_child() === w.root);
    const clock = w.cards.get('clock');
    check('the clock shows the time without seconds', /^\d\d:\d\d$|^\d{1,2}:\d\d (AM|PM)$/.test(clock._time.text), clock._time.text);
    check('and the date', clock._date.text.length > 5);
    check('today is marked in the calendar', w.cards.get('calendar')._grid.get_children().filter(l => l.has_style_class_name('sp-widget-today')).length === 1);
    check('the calendar has the real day', w.cards.get('calendar')._grid.get_children().find(l => l.has_style_class_name('sp-widget-today')).text === `${new Date().getDate()}`);

    // the pointer: widgets that are not buttons give the desktop its clicks
    const [cx, cy] = [clock.actor.x + 20, clock.actor.y + 20];
    const at = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, cx, cy);
    check('a click on a widget reaches the wallpaper', at && !w.root.contains(at) && at instanceof Meta.BackgroundActor, at?.constructor.name);

    // another screen size: stored cells are untouched, widgets stay on screen and apart, and it comes back exactly
    const s = w._settings;
    s.set_string('layout', JSON.stringify([entry('clock', 'tl', 0, 0), entry('calendar', 'tr', 0, 0), entry('battery', 'bl', 0, 0),
        entry('media', 'br', 0, 0), entry('system', 'tl', 4, 5, 'medium')]));
    await sleep(500);
    const places = () => JSON.stringify([...w.cards].map(([k, c]) => [k, c.actor.x, c.actor.y, c.placed]));
    const first = places();
    const stored = s.get_string('layout');
    const original = Main.layoutManager.getWorkAreaForMonitor;
    Main.layoutManager.getWorkAreaForMonitor = i => {
        const a = original.call(Main.layoutManager, i);
        return {x: a.x, y: a.y, width: 1280, height: 688};
    };
    w.layout();
    const small = places();
    const rects = [...w.cards.values()].filter(c => c.placed).map(c => c.actor);
    check('on a smaller screen everything is inside it', rects.every(a => a.x >= 0 && a.y >= 0 && a.x + a.width <= 1280 && a.y + a.height <= 720), small);
    check('and nothing overlaps', rects.every((a, i) => rects.every((b, j) => i === j || a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)), small);
    check('the right corner stays the right corner', w.cards.get('calendar').actor.x + w.cards.get('calendar').actor.width > 1200, small);
    check('stored layout is untouched', s.get_string('layout') === stored);
    Main.layoutManager.getWorkAreaForMonitor = original;
    w.layout();
    check('back at the first size: exactly the first layout', places() === first, `${first}\n${places()}`);
    s.reset('layout');
    await sleep(300);

    // J6
    s.set_string('layout', JSON.stringify([entry('clock', 'tl', 0, 0), entry('calendar', 'tl', 0, 2), entry('system', 'tr', 0, 0)]));
    await sleep(600);
    const system = w.cards.get('system');
    const paints = new Paints();
    w.root.add_effect(paints);
    const watch = async ms => {
        const before = paints.count;
        await sleep(ms);
        return paints.count - before;
    };
    check('seen: timers run (clock, calendar, system)', timers.size >= 3 && system._timer, timers.size);
    check('seen: the system numbers are updated', await until(() => system._cpu._value.text.endsWith('%') && system._mem._value.text.endsWith('%'), 6000), system._cpu._value.text);
    const seenPaints = await watch(2500);
    log('paints in 2.5 s while visible', seenPaints);
    check('seen: it is drawn (every 2 s)', seenPaints > 0 && seenPaints < 40, seenPaints);

    openWindow('cover');
    check('a window opens', await until(() => windows().length === 1));
    const win = windows()[0];
    // a window over only part of the screen changes nothing
    await sleep(500);
    check('a window beside them: still running', timers.size >= 3);
    win.maximize(Meta.MaximizeFlags.BOTH);
    check('covered completely: no timer at all', await until(() => timers.size === 0, 3000), timers.size);
    check('covered: hidden', !w.root.visible && [...w.cards.values()].every(c => !c.seen && !c.actor.visible));
    check('covered: no redraw in 3 s', await watch(3000) === 0);
    win.unmaximize(Meta.MaximizeFlags.BOTH);
    check('uncovered: running again', await until(() => timers.size >= 3 && w.root.visible, 3000), timers.size);
    win.make_fullscreen();
    check('fullscreen: no timer', await until(() => timers.size === 0, 3000), timers.size);
    check('fullscreen: no redraw', await watch(2500) === 0);
    win.unmake_fullscreen();
    check('out of fullscreen: running again', await until(() => timers.size >= 3, 3000));

    win.maximize(Meta.MaximizeFlags.BOTH);
    await until(() => timers.size === 0, 3000);
    const ws = global.workspace_manager;
    ws.append_new_workspace(false, global.get_current_time());
    ws.get_workspace_by_index(1).activate(global.get_current_time());
    check('another workspace without windows: seen again', await until(() => timers.size >= 3 && w.root.visible, 3000), timers.size);
    ws.get_workspace_by_index(0).activate(global.get_current_time());
    check('back under the covering window: quiet', await until(() => timers.size === 0, 3000), timers.size);
    check('and no redraw', await watch(2500) === 0);
    win.unmaximize(Meta.MaximizeFlags.BOTH);
    await until(() => timers.size >= 3, 3000);

    Main.overview.show();
    check('overview: no timer, not drawn', await until(() => timers.size === 0 && !w.root.visible, 3000), timers.size);
    await sleep(1200);
    await shot(`${prefix}-overview`);
    check('overview: no redraw', await watch(2000) === 0);
    Main.overview.hide();
    check('after the overview: running again', await until(() => timers.size >= 3 && w.root.visible, 3000));

    // fading is opacity only
    s.set_boolean('fade', true);
    check('fading: with a window open the widgets are see-through', await until(() => w.root.opacity < 255, 2000), w.root.opacity);
    check('fading changes nothing else', w.root.visible && w.cards.get('clock').seen && w.cards.get('clock').actor.opacity === 255);
    windows().forEach(x => x.delete(global.get_current_time()));
    await until(() => !windows().length);
    check('no window: solid again', await until(() => w.root.opacity === 255, 2000), w.root.opacity);
    s.set_boolean('fade', false);
    root_remove(w, paints);
    ws.get_workspace_by_index(1)?.activate(global.get_current_time());
    await sleep(300);
    ws.get_workspace_by_index(0).activate(global.get_current_time());

    // a lock disables the module: nothing is left running or drawn
    Main.sessionMode.pushMode('unlock-dialog');
    await sleep(500);
    check('locked: the module is gone with its timers and actors', !ext._modules && timers.size === 0 && !Main.layoutManager._backgroundGroup.get_children().some(a => a.name === 'spaces-widgets'));
    Main.sessionMode.popMode('unlock-dialog');
    await sleep(800);
}

function root_remove(w, paints) {
    w.root.remove_effect(paints);
}
