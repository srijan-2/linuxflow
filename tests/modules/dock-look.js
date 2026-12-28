// How the dock looks and moves: magnification, names, previews, menu, badges, all edges and sizes. Pictures to look at.
// run: KILL=600
// run: SIZE=1280x720 KILL=600
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {check, env, film, frameTimes, log, pointer, shot, sleep, until} from '../harness/lib.js';
import {icon, ICONS, id, install, pin, place, setup, start} from './dock/apps.js';

const size = env('SIZE')[0];
const [W, H] = size.split('x').map(Number);
const picture = name => shot(`dock-${name}-${size}`);
const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
const report = (name, values) => Gio.DBus.session.emit_signal(null, '/x', 'com.canonical.Unity.LauncherEntry', 'Update',
    new GLib.Variant('(sa{sv})', [`application://${id(name)}`, values]));
const box = actor => {
    const e = actor.get_transformed_extents();
    return {x1: e.origin.x, y1: e.origin.y, x2: e.origin.x + e.size.width, y2: e.origin.y + e.size.height};
};

// Everything the lens must hold at any pointer position
function lensed(bar, vertical) {
    const [from, to] = vertical ? ['y1', 'y2'] : ['x1', 'x2'];
    const icons = bar._parts.map(p => p.actor).filter(a => a.picture).map(a => box(a.picture));
    const apart = icons.every((b, i) => !i || b[from] >= icons[i - 1][to]);
    const surface = {from: box(bar._ends[0].piece)[from], to: box(bar._ends[1].piece)[to]};
    const inside = surface.from <= icons[0][from] && surface.to >= icons.at(-1)[to] &&
        surface.from >= 0 && surface.to <= (vertical ? H : W);
    return apart && inside;
}

export async function run() {
    const {ext, settings, dock} = await setup(Object.keys(ICONS).slice(0, 6), {others: ['Music']});
    const bar = () => dock._bar;
    await sleep(500);
    await picture('idle');
    await start('Files');
    await start('Files');
    await start('Music');
    await until(() => bar()._shown);
    await sleep(400);
    await picture('running');

    // magnification
    const names = ['Files', 'Calc', 'app-grid'];
    let laidOut = 0;
    const watched = [bar()._hit, ...[...bar()._items.values()]];
    watched.forEach(a => a.connectObject('notify::allocation', () => laidOut++, dock));
    let good = true;
    for (const name of names) {
        const [x, y] = place(dock, name);
        await pointer.move(x, y, 8);
        await until(() => bar()._zoom.value === 1);
        const item = icon(dock, name);
        good &&= Math.abs(item.button.scale_x - settings.get_double('magnification')) < 0.02 && lensed(bar());
        const [sx] = pointer.center(item.picture);
        good &&= Math.abs(sx - x) < 1.5;
        await picture(`zoom-${name}`);
    }
    check('the icon under the pointer is largest and stays there, the others make room, all inside the surface', good);
    for (let i = 0; i <= 60; i++) {
        bar()._point(bar()._middle + (i / 60 - 0.5) * 2 * bar()._half.to);
        good &&= lensed(bar());
    }
    check('so it is at 60 more pointer positions', good);
    check('without laying anything out again', laidOut === 0, laidOut);
    await pointer.move(W / 2, H / 2);
    await until(() => bar()._zoom.value === 0);
    check('at rest every icon has its own size again', [...bar()._items.values()].every(i => i.button.scale_x === 1));
    watched.forEach(a => a.disconnectObject(dock));

    // what it costs. The pointer goes to and fro as fast as frames come
    const cost = async (label, step) => {
        const id = global.stage.connect('before-paint', step);
        step();
        const t = await frameTimes(() => sleep(2000));
        global.stage.disconnect(id);
        log(`note: ${label}: median ${t.median.toFixed(2)} ms, p95 ${t.p95.toFixed(2)} ms, ${t.frames} frames`);
        return t;
    };
    const measure = async label => {
        let i = 0;
        const other = await cost(`${label}, one actor of the same size moving instead`, () => (bar()._shape.translation_y = i++ % 2 / 10));
        bar()._shape.translation_y = 0;
        bar()._zoom.value = 1;
        const lens = await cost(`${label}, magnifying`, () => bar()._point(bar()._middle + Math.sin(i++ / 40) * bar()._half.to));
        const t0 = GLib.get_monotonic_time();
        for (let n = 0; n < 1000; n++)
            bar()._point(bar()._middle + n % 300 - 150);
        log(`note: ${label}: one step of the lens takes ${((GLib.get_monotonic_time() - t0) / 1e6).toFixed(3)} ms of JavaScript`);
        bar()._zoom.value = 0;
        check(`${label}: a frame stays under 8 ms`, lens.median < 8, `${lens.median} (${other.median} without)`);
    };
    await measure('8 icons');

    // name, previews, menu
    await pointer.move(...place(dock, 'Web'), 5);
    check('the name shows', await until(() => bar()._tip.visible && bar()._tip.text === 'Web'));
    await sleep(200);
    await picture('tip');
    await pointer.move(...place(dock, 'Files'), 5);
    check('previews open by themselves', await until(() => bar()._previews.item === icon(dock, 'Files')));
    await sleep(300);
    await picture('previews');
    const open = box(bar()._previews.box);
    check('previews are inside the screen and clear of the magnified icon', open.x1 >= 0 && open.x2 <= W && open.y1 >= 0 &&
        open.y2 <= box(icon(dock, 'Files').picture).y1, JSON.stringify(open));
    await pointer.click(...place(dock, 'Files'), Clutter.BUTTON_SECONDARY);
    await until(() => icon(dock, 'Files').menu?.isOpen);
    await sleep(400);
    check('the icon stays large while its menu is open', bar()._zoom.value === 1, bar()._zoom.value);
    await picture('menu');
    icon(dock, 'Files').menu.close();
    await pointer.move(W / 2, H / 3);

    // badges
    report('Mail', {'count': new GLib.Variant('x', 3), 'count-visible': new GLib.Variant('b', true)});
    report('Web', {'count': new GLib.Variant('x', 128), 'count-visible': new GLib.Variant('b', true)});
    report('Text', {'progress': new GLib.Variant('d', 0.4), 'progress-visible': new GLib.Variant('b', true)});
    report('Photos', {'urgent': new GLib.Variant('b', true)});
    await until(() => icon(dock, 'Web')._badge.visible);
    await sleep(500);
    await picture('badges');
    await pointer.move(...place(dock, 'Web'), 5);
    await sleep(250);
    await picture('badges-zoomed');
    await pointer.move(W / 2, H / 3);

    // films
    if (W === 1920) {
        await film('dock-magnify', () => pointer.move(...place(dock, 'Calc'), 4), {slow: 300, ms: 24});
        await pointer.move(W / 2, H / 3);
        await film('dock-launch', () => icon(dock, 'Calc').launch(), {slow: 200, ms: 45});
        icon(dock, 'Calc').stopLaunch();
        settings.set_string('visibility', 'hide');
        await until(() => !bar()._slider.visible);
        await film('dock-reveal', () => {
            bar()._revealed = true; // without the timer, which film() does not slow down
            bar()._sync();
        }, {slow: 300, ms: 30});
        bar()._revealed = false;
        settings.set_string('visibility', 'windows');
        await until(() => bar()._shown);
    }

    // glass, light, high contrast, large text
    ext._settings.set_boolean('module-glass', true);
    await sleep(800);
    for (const [name, scheme, contrast] of [['glass-dark', 'prefer-dark', false], ['glass-light', 'prefer-light', false], ['contrast', 'prefer-dark', true]]) {
        desktop.set_string('color-scheme', scheme);
        desktop.set_string('gtk-theme', scheme === 'prefer-dark' ? 'Yaru-dark' : 'Yaru');
        a11y.set_boolean('high-contrast', contrast);
        await sleep(700);
        await pointer.move(...place(dock, 'Files'), 5);
        await until(() => bar()._previews.item);
        await sleep(400);
        await picture(name);
        await pointer.move(W / 2, H / 3);
        await until(() => !bar()._previews.item);
    }
    a11y.set_boolean('high-contrast', false);
    desktop.set_double('text-scaling-factor', 1.5);
    await sleep(500);
    await pointer.move(...place(dock, 'Files'), 5);
    await until(() => bar()._previews.item);
    await sleep(400);
    await picture('large-text');
    const large = box(bar()._previews.box);
    check('large text: previews stay inside', large.x1 >= 0 && large.x2 <= W && large.y1 >= 0, JSON.stringify(large));
    desktop.reset('text-scaling-factor');
    await pointer.move(W / 2, H / 3);
    settings.set_string('visibility', 'always'); // the windows have grown with the text, so it would hide
    await measure('8 icons with blur');

    // the other edges
    for (const side of ['left', 'right']) {
        settings.set_string('position', side);
        await until(() => dock._bar?._shown);
        await sleep(600);
        await picture(side);
        await pointer.move(...place(dock, 'Files'), 5);
        await until(() => bar()._previews.item);
        await sleep(400);
        await picture(`${side}-previews`);
        check(`${side}: magnified inside the screen, icons apart`, lensed(bar(), true));
        const b = box(bar()._previews.box);
        check(`${side}: previews beside the icon and inside`, b.x1 >= 0 && b.x2 <= W && b.y1 >= 0 && b.y2 <= H, JSON.stringify(b));
        await pointer.move(W / 2, H / 3);
        await until(() => bar()._zoom.value === 0);
        await sleep(400);
    }
    settings.set_string('position', 'bottom');

    // one, and more than fit
    const many = Array.from({length: 25}, (_, i) => `App${String(i).padStart(2, '0')}`);
    const icons = Object.values(ICONS);
    many.forEach((name, i) => (ICONS[name] = icons[i % icons.length]));
    await install(many);
    for (const [count, name] of [[1, 'one'], [25, 'full']]) {
        pin(many.slice(0, count));
        await until(() => bar()._items.size === count + 3);
        await sleep(500);
        await pointer.move(...place(dock, many[count >> 1]), 5);
        await sleep(300);
        await picture(name);
        let fits = true;
        bar()._zoom.value = 1;
        for (let i = 0; i <= 40; i++) {
            bar()._point(bar()._middle + (i / 40 - 0.5) * 2 * bar()._half.to);
            fits &&= lensed(bar());
        }
        check(`${count} pinned: everything fits, magnified anywhere`, fits, `icon ${bar()._metrics.icon}`);
        await pointer.move(W / 2, H / 3);
    }
    await sleep(500);
    await measure('28 icons with blur');
}
