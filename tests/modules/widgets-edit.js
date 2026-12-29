// Widgets: edit mode (J5) by mouse and by keyboard alone, the three ways in, stored layout, broken data, 20 x on/off.
// run: GLASS=0 SIZE=1920x1080
// run: GLASS=0 SIZE=1280x720
// run: GLASS=0 SIZE=3840x2160
// run: GLASS=1 SIZE=1920x1080
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, pointer, press, shot, sleep, until} from '../harness/lib.js';
import {cardsModule, mod, prefix, start} from './widgets.js';

const entry = (kind, corner, col, row, size = 'small') => ({kind, size, corner, col, row});
const stored = w => JSON.parse(w._settings.get_string('layout'));
const of = (w, kind) => stored(w).find(e => e.kind === kind);
const menu = () => Main.layoutManager._bgManagers[0].backgroundActor._backgroundMenu;
const items = () => menu()._getMenuItems().filter(i => i.label?.text === 'Edit desktop widgets');
const buttons = actor => {
    const out = [];
    (function walk(a) {
        if (a instanceof St.Button)
            out.push(a);
        a.get_children().forEach(walk);
    })(actor);
    return out;
};

export async function run() {
    Main.overview.hide();
    const ext = await start({layout: [entry('clock', 'tl', 0, 0), entry('calendar', 'tl', 0, 2), entry('battery', 'br', 0, 0)]});
    const w = mod(ext);
    const {timers} = await cardsModule(ext);
    const s = w._settings;
    const edit = () => w._edit;
    const sz = `${prefix}-${w.geometry.monitor.width}`;

    // in: from the desktop's own menu
    menu().open();
    await sleep(400);
    check('the desktop menu has our one item', items().length === 1, items().length);
    menu().open();
    check('and still one when opened again', items().length === 1);
    items()[0].emit('activate', null);
    check('the item starts edit mode', await until(() => edit().active, 2000));
    await sleep(400);
    check('edit mode: a modal grab, the widgets above the windows', Main.modalCount > 0 && w.root.get_parent().name === 'spaces-widgets-edit');
    check('a visible grid and a handle per widget', edit()._lines_.visible && edit()._handles.size === 3);
    await shot(`${sz}-edit`);
    await press(Clutter.KEY_Escape);
    check('Esc ends it, the widgets go back below the windows', await until(() => !edit().active, 2000) && Main.modalCount === 0 &&
        w.root.get_parent() === Main.layoutManager._backgroundGroup && w.root.get_parent().get_last_child() === w.root);

    // in: from preferences (a key that is set back at once) and by shortcut (unset by default)
    check('the shortcut is unset by default', s.get_strv('edit-shortcut').length === 0);
    s.set_boolean('edit-request', true);
    check('preferences start it, and the request is cleared', await until(() => edit().active && !s.get_boolean('edit-request'), 2000));
    edit().stop();
    s.set_strv('edit-shortcut', ['<Control><Alt>w']);
    await sleep(300);
    await press(Clutter.KEY_Control_L, Clutter.KEY_Alt_L, Clutter.KEY_w);
    check('the shortcut starts it', await until(() => edit().active, 2000));
    await press(Clutter.KEY_Control_L, Clutter.KEY_Alt_L, Clutter.KEY_w);
    check('and ends it', await until(() => !edit().active, 2000) || (edit().stop(), false));
    s.set_strv('edit-shortcut', []);

    // keyboard alone
    w.edit();
    await sleep(500);
    const focus = () => global.stage.key_focus?._kind;
    check('focus is on a widget', ['clock', 'calendar', 'battery'].includes(focus()), focus());
    for (let i = 0; i < 4 && focus() !== 'clock'; i++)
        await press(Clutter.KEY_Tab);
    check('Tab moves between widgets', focus() === 'clock');
    const {col, row} = of(w, 'clock') ?? {col: 0, row: 0};
    await press(Clutter.KEY_Down);
    check('an arrow into another widget does nothing, and says so', of(w, 'clock').row === row && edit()._note.text.includes('No room'), JSON.stringify(stored(w)));
    for (let i = 0; i < 3; i++)
        await press(Clutter.KEY_Right);
    await press(Clutter.KEY_Down);
    check('arrows move the focused widget one cell each', await until(() => of(w, 'clock')?.col === col + 3 && of(w, 'clock')?.row === row + 1, 2000), JSON.stringify(stored(w)));
    check('focus stays on it', focus() === 'clock');
    await press(Clutter.KEY_Up);
    for (let i = 0; i < 4; i++)
        await press(Clutter.KEY_Left);
    await press(Clutter.KEY_Up);
    check('at the edge it stays on the screen', of(w, 'clock').col === 0 && of(w, 'clock').row === 0, JSON.stringify(of(w, 'clock')));
    while (focus() !== 'calendar')
        await press(Clutter.KEY_Tab);
    await press(Clutter.KEY_plus);
    check('+ makes it larger', await until(() => of(w, 'calendar').size === 'medium' && w.cards.get('calendar').size === 'medium', 2000), JSON.stringify(of(w, 'calendar')));
    await press(Clutter.KEY_minus);
    check('- makes it smaller', await until(() => of(w, 'calendar').size === 'small', 2000));
    while (focus() !== 'clock')
        await press(Clutter.KEY_Tab);
    await press(Clutter.KEY_plus);
    check('a widget with one size ignores +', of(w, 'clock').size === 'small');
    while (focus() !== 'battery')
        await press(Clutter.KEY_Tab);
    await press(Clutter.KEY_Delete);
    check('Delete removes it', await until(() => !of(w, 'battery') && !w.cards.has('battery'), 2000), JSON.stringify(stored(w)));
    check('and it is offered in the add list', w.addable().includes('battery') && buttons(edit()._add).some(b => b.accessible_name === 'Add Battery'));
    // the add list with the pointer
    await pointer.move(960, 600);
    const add = buttons(edit()._add).find(b => b.accessible_name === 'Add Media');
    await pointer.click(...pointer.center(add));
    check('the add list adds a widget', await until(() => of(w, 'media') && w.cards.has('media') && w.cards.get('media').placed, 2000), JSON.stringify(stored(w)));
    check('and it does not overlap or leave the screen', (() => {
        const a = [...w.cards.values()].filter(c => c.placed).map(c => c.actor);
        const m = w.geometry.monitor;
        return a.every(x => x.x >= m.x && x.y >= m.y && x.x + x.width <= m.x + m.width && x.y + x.height <= m.y + m.height) &&
            a.every((x, i) => a.every((y, j) => i === j || x.x + x.width <= y.x || y.x + y.width <= x.x || x.y + x.height <= y.y || y.y + y.height <= x.y));
    })());

    // the mouse: drag
    const handle = edit()._handles.get('clock');
    const from = pointer.center(handle);
    const before = JSON.stringify(of(w, 'clock'));
    await pointer.drag(from, [from[0] + 400, from[1] + 240]);
    await sleep(400);
    const c = of(w, 'clock');
    check('dragging moves it to cells', JSON.stringify(c) !== before && c.col >= 4 && c.row >= 2, `${before} -> ${JSON.stringify(c)}`);
    check('the card is where its handle is', Math.abs(w.cards.get('clock').actor.x - edit()._handles.get('clock').x) < 2);
    const calendarAt = pointer.center(edit()._handles.get('calendar'));
    await pointer.drag(pointer.center(edit()._handles.get('clock')), calendarAt);
    await sleep(400);
    const rect = k => { const a = w.cards.get(k).actor; return [a.x, a.y, a.x + a.width, a.y + a.height]; };
    const [a, b] = [rect('clock'), rect('calendar')];
    check('dropped onto another: they do not overlap', a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], `${a} ${b}`);
    // the buttons on a widget
    const tools = buttons(edit()._handles.get('calendar')._tools);
    await pointer.click(...pointer.center(tools.find(t => t.accessible_name.startsWith('Make larger'))));
    check('the buttons on a widget work: larger', await until(() => of(w, 'calendar').size === 'medium', 2000));
    await sleep(400);
    const rm = buttons(edit()._handles.get('calendar')._tools).find(t => t.accessible_name.startsWith('Remove'));
    const hit = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, ...pointer.center(rm));
    log('remove button', rm.accessible_name, rm.visible, JSON.stringify(pointer.center(rm)), 'hit', hit?.accessible_name, hit?.constructor.name);
    await pointer.click(...pointer.center(rm));
    check('remove', await until(() => !of(w, 'calendar'), 2000));
    await shot(`${sz}-edit-2`);
    check('every control has a name', buttons(edit()._shield).every(x => x.accessible_name));
    const done = edit()._finish;
    await pointer.click(...pointer.center(done));
    check('Done ends it', await until(() => !edit().active, 2000));
    await sleep(300);
    check('the layout lasts: switched off and on, the same widgets', await (async () => {
        const kinds = [...w.cards.keys()].sort().join();
        ext._settings.set_boolean('module-widgets', false);
        await sleep(300);
        ext._settings.set_boolean('module-widgets', true);
        await sleep(600);
        return [...mod(ext).cards.keys()].sort().join() === kinds;
    })());

    // off in the middle of an edit
    const w2 = mod(ext);
    w2.edit();
    await sleep(300);
    ext._settings.set_boolean('module-widgets', false);
    await sleep(300);
    check('off in the middle of an edit: no grab, no editor, no widgets, no item',
        Main.modalCount === 0 && !Main.uiGroup.get_children().some(a => a.name === 'spaces-widgets-edit') && items().length === 0 && timers.size === 0);
    ext._settings.set_boolean('module-widgets', true);
    await sleep(500);

    // broken data never stops the start
    for (const bad of ['{{{', '42', '[1,2,"x",null]', '[{"kind":"clock","size":"huge","corner":"zz","col":-4,"row":1e99}]', 'x'.repeat(100000)]) {
        ext._settings.set_boolean('module-widgets', false);
        await sleep(100);
        ext._settings.set_boolean('module-widgets', true);
        await sleep(100);
        mod(ext)._settings.set_string('layout', bad);
        await sleep(300);
        check(`broken layout ${bad.slice(0, 14)}: it runs, nothing throws`, !ext._modules.errors.size && !!mod(ext) && [...mod(ext).cards.values()].every(x => x.actor.visible || !x.placed), '');
    }
    mod(ext)._settings.set_string('layout', JSON.stringify([entry('clock', 'tl', 0, 0), {kind: 'bogus'}, entry('calendar', 'qq', 0, 0), entry('battery', 'bl', 0, 0)]));
    await sleep(300);
    check('a bad entry is skipped, the rest is used', [...mod(ext).cards.keys()].join() === 'clock,battery', [...mod(ext).cards.keys()]);
    for (const key of ['units', 'ports'])
        mod(ext)._settings.reset(key);

    // ended or removed in the middle of a drag
    mod(ext)._settings.reset('layout');
    await sleep(300);
    const m = mod(ext);
    for (const [key, name] of [[Clutter.KEY_Escape, 'Esc'], [Clutter.KEY_Delete, 'Delete']]) {
        m.edit();
        await sleep(400);
        const {x, y} = m.cards.get('clock').target;
        await pointer.move(x + 30, y + 30);
        await pointer.button(true);
        await pointer.move(x + 330, y + 200, 8);
        await press(key);
        await pointer.move(x + 360, y + 230, 4);
        await pointer.button(false);
        await sleep(400);
        const clock = m.cards.get('clock');
        if (name === 'Esc')
            check('Esc in the middle of a drag: back where it was', !m._edit.active && clock.actor.x === x && clock.actor.y === y, `${clock.actor.x} ${clock.actor.y}`);
        else
            check('Delete in the middle of a drag: gone, and nothing is held', m._edit.active && !clock && !m._edit._drag);
        m._edit.stop();
    }

    // 20 x on/off leaves nothing
    mod(ext)._settings.reset('layout');
    const tally = (a = Main.uiGroup, out = new Map()) => {
        if (a === Main.overview._overview.controls.appDisplay)
            return out; // GNOME fills its app grid when it finds the time
        const k = `${a.constructor.name}.${a.style_class ?? ''}`;
        out.set(k, (out.get(k) ?? 0) + 1);
        a.get_children().forEach(c => tally(c, out));
        return out;
    };
    const count = () => [Main.layoutManager._backgroundGroup, Main.uiGroup].map(g => [...tally(g).values()].reduce((a, b) => a + b, 0)).join('+');
    const sheets = () => St.ThemeContext.get_for_stage(global.stage).get_theme().get_custom_stylesheets().length;
    ext._settings.set_boolean('module-widgets', false);
    await sleep(400);
    menu().open();
    menu().close();
    const base = [count(), sheets()];
    const was = tally();
    for (let i = 0; i < 20; i++) {
        ext._settings.set_boolean('module-widgets', true);
        await sleep(80);
        if (i % 5 === 0)
            mod(ext).edit();
        await sleep(80);
        ext._settings.set_boolean('module-widgets', false);
        await sleep(80);
    }
    await sleep(500);
    menu().open();
    menu().close();
    log('grown', [...tally()].filter(([k, n]) => n > (was.get(k) ?? 0)).map(([k, n]) => `${was.get(k) ?? 0}->${n} ${k}`).slice(0, 10).join('; '));
    check('20 x on and off: no actors, stylesheets, timers or menu items left', JSON.stringify([count(), sheets()]) === JSON.stringify(base) && timers.size === 0 && items().length === 0 && Main.modalCount === 0,
        `${base} ${count()} ${sheets()} ${timers.size} ${items().length}`);
}
