// SPDX-License-Identifier: GPL-2.0-or-later
// Motion, windows: open, close, minimise, resize, show desktop. Above all: whatever happens in the middle of an
// animation, Mutter hears of its end exactly once and no window stays hidden, moved, scaled or see-through.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, press, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';

const st = St.Settings.get();
const wm = global.window_manager;
// Headless frames count as 16 ms each but take less, so a normal animation is over at once. This makes one last seconds.
const SLOW = 60;

const PAIRS = {
    'map': 'completed_map', 'destroy': 'completed_destroy', 'minimize': 'completed_minimize',
    'unminimize': 'completed_unminimize', 'size-change': 'completed_size_change',
    'switch-workspace': 'completed_switch_workspace',
};
const count = {};
function watch() {
    for (const [signal, method] of Object.entries(PAIRS)) {
        count[signal] = count[method] = 0;
        wm.connect(signal, () => count[signal]++);
        const original = wm[method];
        wm[method] = function (...args) {
            count[method]++;
            return original.apply(this, args);
        };
    }
}
const balance = () => Object.entries(PAIRS).filter(([s, m]) => count[s] !== count[m]).map(([s, m]) => `${s} ${count[s]}:${count[m]}`).join(' ');

function client(title, {dialog = false} = {}) {
    const launcher = new Gio.SubprocessLauncher();
    launcher.setenv('WAYLAND_DISPLAY', 'spikes-0', true);
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    return launcher.spawnv(['gjs', '-c', `imports.gi.versions.Gtk='4.0';
        const {Gtk, GLib} = imports.gi; Gtk.init();
        const w = new Gtk.Window({title: '${title}', default_width: 600, default_height: 400});
        w.present();
        if (${dialog}) GLib.timeout_add(0, 800, () => {
            new Gtk.Window({title: '${title} dialog', transient_for: w, default_width: 300, default_height: 200}).present();
            return false;
        });
        new GLib.MainLoop(null, false).run();`]);
}
const find = title => global.display.list_all_windows().find(w => w.title === title);
const actorOf = title => find(title)?.get_compositor_private();
let stepping = () => false;
const busy = () => stepping() || Main.wm._workspaceAnimation._switchData || ['_mapping', '_destroying', '_minimizing', '_unminimizing', '_resizing', '_resizePending']
    .some(set => Main.wm[set].size);

// what is wrong with a window that should be plainly there
function wrong(title) {
    const window = find(title), actor = actorOf(title);
    if (!actor)
        return 'no window';
    const rect = window.get_buffer_rect();
    return Object.entries({
        hidden: actor.visible === window.minimized,
        opacity: actor.opacity !== 255,
        scale: actor.scale_x !== 1 || actor.scale_y !== 1,
        translation: actor.translation_x !== 0 || actor.translation_y !== 0,
        place: !window.minimized && (actor.x !== rect.x || actor.y !== rect.y),
        effect: actor.get_effects().length > 0,
        frozen: !!actor.__animationInfo,
    }).filter(([, bad]) => bad).map(([what]) => what).join();
}
let before; // everything that is there anyway, except windows
const extras = () => [...global.window_group.get_children(), ...Main.uiGroup.get_children()]
    .filter(a => !(a instanceof Meta.WindowActor) && !a.has_style_class_name?.('dash-label')); // GNOME's own, one per app
const leftovers = () => extras().filter(a => !before.has(a)).map(a => ` left over: ${a}`).join();
async function settled(name, ...titles) {
    st.slow_down_factor = 1;
    await until(() => !busy(), 60000);
    await sleep(700);
    const bad = titles.map(t => wrong(t)).join('') + balance() + leftovers();
    check(name, !busy() && !bad, bad || 'still busy');
}
// starts something in slow motion and returns while it goes on
async function during(set, start, ms = 250) {
    st.slow_down_factor = SLOW;
    start();
    const running = await until(() => Main.wm[set].size, 5000);
    await sleep(ms);
    if (!running || !Main.wm[set].size)
        check(`${set} is still running when it is disturbed`, false, 'it was over');
}

export async function run() {
    const ext = await spaces('motion');
    const settings = ext.getSettings('org.gnome.shell.extensions.spaces.motion');
    const module = () => ext._modules?.get('motion');
    stepping = () => {
        const part = module()?._running.get('windows')?.[1], fold = module()?._running.get('minimise')?.[0];
        return part?._copies.size || part?._returning.size || fold?._fading.size;
    };
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    watch();
    before = new Set(extras());

    // open
    let a;
    await during('_mapping', () => (a = client('a')), 300);
    let actor = actorOf('a');
    check('a window opens growing and fading in', actor.opacity < 255 && actor.scale_x < 1 && actor.translation_y > 0,
        `${actor.opacity} ${actor.scale_x}`);
    await settled('open', 'a');

    // minimise to the panel, and back
    const picture = () => module()._running.get('minimise')[0]._running.get(actor);
    const progress = () => picture()?.picture.get_effect('spaces-ribbon').progress;
    await during('_minimizing', () => find('a').minimize());
    const [ix, iy] = ext._indicator.get_transformed_position();
    const {lume} = picture();
    check('it goes to the workspace name in the panel',
        Math.abs(lume.x + 12 - ix - ext._indicator.width / 2) < 1 && lume.y === iy + ext._indicator.height, `${lume.x} ${lume.y}`);
    const shape = progress();
    find('a').unminimize();
    await until(() => Main.wm._unminimizing.size);
    const turned = progress();
    check('restoring while minimising turns round from the same shape', shape > 0.01 && Math.abs(turned - shape) < 0.05, `${shape} ${turned}`);
    await sleep(200);
    check('and goes back', (progress() ?? 0) < turned, `${turned} ${progress()}`);
    find('a').minimize();
    await until(() => Main.wm._minimizing.size);
    await settled('minimise, restore, minimise', 'a');
    check('minimised', find('a').minimized && !actor.visible);
    find('a').unminimize();
    await settled('restore', 'a');

    for (let i = 0; i < 10; i++) {
        find('a').minimize();
        await sleep(i * 7);
        find('a').unminimize();
        await sleep(i * 5);
    }
    await settled('minimise and restore ten times in quick succession', 'a');

    // a dock tells where its icon is
    for (const [side, x, y] of [['bottom', 900, 1020], ['left', 8, 500], ['right', 1860, 500]]) {
        find('a').set_icon_geometry(new Mtk.Rectangle({x, y, width: 48, height: 48}));
        await during('_minimizing', () => find('a').minimize(), 100);
        const {x: lx, y: ly, width, height} = picture().lume;
        const ok = {
            bottom: lx + width / 2 === x + 24 && ly + height === y,
            left: lx === x + 48 && ly + height / 2 === y + 24,
            right: lx + width === x && ly + height / 2 === y + 24,
        }[side];
        check(`it goes to a dock icon, ${side}`, ok, `${lx} ${ly} ${width}x${height}`);
        find('a').unminimize();
        await settled(`dock ${side}`, 'a');
    }
    find('a').set_icon_geometry(new Mtk.Rectangle());

    // sizes
    const visual = () => {
        const [x, y] = actor.get_transformed_position(), [w, h] = actor.get_transformed_size();
        return {x, y, w, h};
    };
    for (const [name, there, back] of [
        ['maximise', w => w.maximize(3), w => w.unmaximize(3)],
        ['snap', w => w.maximize(Meta.MaximizeFlags.VERTICAL), w => w.unmaximize(Meta.MaximizeFlags.VERTICAL)],
        ['fullscreen', w => w.make_fullscreen(), w => w.unmake_fullscreen()],
    ]) {
        const from = visual();
        await during('_resizing', () => there(find('a')), 0);
        const start = visual();
        check(`${name} starts at the old size`, Math.abs(start.w - from.w) < 0.3 * from.w && Math.abs(start.x - from.x) < 40,
            JSON.stringify([from, start]));
        await sleep(200);
        const middle = visual();
        back(find('a'));
        await until(() => Main.wm._resizePending.size);
        const held = visual();
        check(`undoing ${name} in the middle goes on from there`, Math.abs(held.w - middle.w) < 0.1 * middle.w &&
            Math.abs(held.h - middle.h) < 0.1 * middle.h, JSON.stringify([middle, held]));
        await until(() => Main.wm._resizing.size);
        await settled(`${name} and back`, 'a');
    }
    for (let i = 0; i < 6; i++) {
        find('a')[i % 2 ? 'unmaximize' : 'maximize'](3);
        await sleep(i * 11);
    }
    await settled('maximise and restore in quick succession', 'a');
    await during('_resizing', () => find('a').maximize(3));
    find('a').minimize();
    await until(() => Main.wm._minimizing.size);
    find('a').unminimize();
    find('a').unmaximize(3);
    await settled('maximise, minimise, restore on top of each other', 'a');

    // the client dies
    const gone = async (name, title) => {
        st.slow_down_factor = 1;
        await until(() => !find(title) && !busy());
        await sleep(500);
        const ghosts = global.get_window_actors().length - global.display.list_all_windows().length;
        check(name, !find(title) && !busy() && !balance() && !leftovers() && !ghosts, balance() + leftovers() + ghosts);
    };
    for (const [name, set, act] of [
        ['opening', '_mapping', () => {}],
        ['minimising', '_minimizing', () => find('b').minimize()],
        ['restoring', '_unminimizing', () => find('b').unminimize()],
        ['maximising', '_resizing', () => find('b').maximize(3)],
        ['closing', '_destroying', () => find('b').delete(global.get_current_time())],
    ]) {
        let b;
        if (set === '_mapping') {
            await during(set, () => (b = client('b')), 100);
        } else {
            b = client('b');
            await until(() => actorOf('b')?.visible && !busy());
            await sleep(200);
            if (set === '_unminimizing') {
                find('b').minimize();
                await until(() => busy());
                await until(() => !busy());
            }
            await during(set, act, 100);
        }
        b.force_exit();
        await sleep(200);
        await gone(`killed while ${name}`, 'b');
    }
    await during('_mapping', () => client('b'), 100);
    find('b').delete(global.get_current_time());
    await until(() => Main.wm._destroying.size, 3000);
    await gone('closed while opening', 'b');

    // dialogs
    let d = client('d', {dialog: true});
    await until(() => actorOf('d')?.visible);
    await until(() => !busy());
    await during('_mapping', () => {}, 100);
    const dialog = actorOf('d dialog');
    const parent = find('d').get_frame_rect(), rect = find('d dialog').get_buffer_rect();
    const pivot = dialog.pivot_point;
    check('a dialog grows out of its parent', dialog.scale_x < 1 &&
        Math.abs(rect.x + pivot.x * rect.width - parent.x - parent.width / 2) < 1 &&
        Math.abs(rect.y + pivot.y * rect.height - parent.y - parent.height / 2) < 1, `${pivot.x} ${pivot.y}`);
    await settled('dialog', 'd', 'd dialog');
    await during('_destroying', () => find('d').delete(global.get_current_time()), 50);
    d.force_exit();
    await gone('parent and dialog closed together', 'd');

    // another workspace in the middle
    const workspaces = global.workspace_manager;
    const go = i => workspaces.get_workspace_by_index(i).activate(global.get_current_time());
    while (workspaces.n_workspaces < 3)
        workspaces.append_new_workspace(false, global.get_current_time());
    for (const [name, set, act] of [
        ['minimising', '_minimizing', () => find('a').minimize()],
        ['restoring', '_unminimizing', () => find('a').unminimize()],
        ['maximising', '_resizing', () => find('a').maximize(3)],
    ]) {
        await during(set, act, 100);
        go(1);
        await sleep(200);
        go(0);
        await settled(`workspace switched while ${name}`, 'a');
    }
    find('a').unmaximize(3);
    await during('_minimizing', () => find('a').minimize(), 100);
    go(1);
    find('a').unminimize();
    await sleep(100);
    go(0);
    await settled('restored on another workspace while minimising', 'a');

    // the overview
    await during('_minimizing', () => find('a').minimize(), 100);
    Main.overview.show();
    st.slow_down_factor = 1;
    await until(() => Main.overview.visible && !Main.overview.animationInProgress);
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    find('a').unminimize();
    await settled('overview while minimising', 'a');
    Main.overview.show();
    await until(() => !Main.overview.animationInProgress);
    a = client('o');
    await until(() => actorOf('o'));
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await settled('opened in the overview', 'o');
    a.force_exit();
    await gone('and killed', 'o');

    // show desktop
    const desktop = () => module()._running.get('windows')[1];
    a = client('e');
    await until(() => actorOf('e') && !busy());
    await sleep(300);
    find('e').move_frame(true, 1200, 500);
    await sleep(300);
    st.slow_down_factor = SLOW;
    await press(Clutter.KEY_Super_L, Clutter.KEY_d);
    await until(() => desktop()._copies.size === 2, 3000);
    await sleep(200);
    const copy = desktop()._copies.get(actorOf('e'));
    check('show desktop: windows step aside and fade', desktop()._copies.size === 2 && copy.opacity < 255 && copy.translation_y > 0,
        `${desktop()._copies.size} ${copy?.opacity}`);
    const faded = copy.opacity;
    await press(Clutter.KEY_Super_L, Clutter.KEY_d);
    check('and come back from where they are', desktop()._copies.size === 0 && Math.abs(actorOf('e').opacity - faded) < 60 &&
        actorOf('e').translation_y > 0, `${faded} ${actorOf('e').opacity}`);
    await settled('show desktop, undone in the middle', 'a', 'e');
    await press(Clutter.KEY_Super_L, Clutter.KEY_d);
    await until(() => !desktop()._copies.size);
    check('the desktop is shown', !actorOf('a').visible && !actorOf('e').visible);
    st.slow_down_factor = SLOW;
    Main.activateWindow(find('e'));
    await sleep(200);
    a.force_exit();
    await gone('killed while coming back', 'e');
    if (!actorOf('a').visible)
        Main.activateWindow(find('a'));
    await settled('desktop and back', 'a');

    // turned off, or the screen locked, in the middle of each
    for (const [name, set, act] of [
        ['minimising', '_minimizing', () => find('a').minimize()],
        ['restoring', '_unminimizing', () => find('a').unminimize()],
        ['maximising', '_resizing', () => find('a').maximize(3)],
        ['shrinking', '_resizing', () => find('a').unmaximize(3)],
        ['opening', '_mapping', () => (a = client('f'))],
    ]) {
        await during(set, act, 100);
        await toggle(SPACES, false);
        check(`off while ${name}: finished at once`, !busy());
        await toggle(SPACES);
        await until(() => module());
        before = new Set(extras()); // Spaces has a new panel menu
        await settled(`off and on while ${name}`, 'a');
    }
    for (const [name, set, act] of [
        ['minimising', '_minimizing', () => find('a').minimize()],
        ['restoring', '_unminimizing', () => find('a').unminimize()],
        ['maximising', '_resizing', () => find('a').maximize(3)],
        ['shrinking', '_resizing', () => find('a').unmaximize(3)],
    ]) {
        await during(set, act, 100);
        Main.sessionMode.pushMode('unlock-dialog');
        check(`locked while ${name}: finished at once`, await until(() => !ext._modules, 3000) && !busy());
        Main.sessionMode.popMode('unlock-dialog');
        await until(() => module());
        before = new Set(extras());
        await settled(`locked and unlocked while ${name}`, 'a');
    }
    a.force_exit();
    await gone('killed after that', 'f');
    st.slow_down_factor = SLOW;
    await press(Clutter.KEY_Super_L, Clutter.KEY_d);
    ext._settings.set_boolean('module-motion', false);
    await press(Clutter.KEY_Super_L, Clutter.KEY_d);
    ext._settings.set_boolean('module-motion', true);
    await settled('off while showing the desktop', 'a');

    // left to GNOME, group by group
    const stock = async (name, on) => {
        await during('_minimizing', () => find('a').minimize(), 100);
        check(`minimise: ${name}`, !!module()._running.get('minimise')?.[0]._running.size === on);
        find('a').unminimize();
        await settled(`minimise: ${name}, window`, 'a');
    };
    settings.set_string('minimise', 'gnome');
    await stock('GNOME', false);
    settings.set_string('minimise', 'scale');
    await stock('shrink', true);
    await during('_minimizing', () => find('a').minimize(), 100);
    settings.set_string('minimise', 'gnome');
    check('switched to GNOME in the middle: finished at once', !busy());
    find('a').unminimize();
    await settled('style changed in the middle', 'a');
    settings.reset('minimise');
    await during('_resizing', () => find('a').maximize(3), 100);
    settings.set_boolean('windows', false);
    find('a').unmaximize(3);
    await settled('windows left to GNOME in the middle', 'a');
    settings.reset('windows');

    // settings
    settings.set_double('speed', 2);
    check('speed', st.slow_down_factor === 0.5, st.slow_down_factor);
    settings.reset('speed');
    check('normal speed again', st.slow_down_factor === 1, st.slow_down_factor);
    for (const [key, value] of [['speed', '900.0'], ['speed', "'fast'"], ['minimise', "'genie'"], ['minimise', '7'], ['windows', "'perhaps'"]]) {
        Gio.Subprocess.new(['dconf', 'write', `/org/gnome/shell/extensions/spaces/motion/${key}`, value],
            Gio.SubprocessFlags.NONE).wait(null);
        await sleep(200);
        find('a').minimize();
        await sleep(50);
        find('a').unminimize();
        await settled(`broken setting ${key}=${value}`, 'a');
        check('and it is ignored', st.slow_down_factor === 1 && settings.get_string('minimise') === 'ribbon', st.slow_down_factor);
        settings.reset(key);
    }

    // no animations: everything is in its final state at once
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    iface.set_boolean('enable-animations', false);
    await until(() => !st.enable_animations);
    find('a').minimize();
    await sleep(60);
    check('animations off: minimised at once', !busy() && !actorOf('a').visible);
    find('a').unminimize();
    await sleep(60);
    check('animations off: back at once', !busy() && !wrong('a'), wrong('a'));
    find('a').maximize(3);
    await sleep(300);
    find('a').unmaximize(3);
    await settled('animations off: size', 'a');
    await press(Clutter.KEY_Super_L, Clutter.KEY_d);
    await press(Clutter.KEY_Super_L, Clutter.KEY_d);
    a = client('g');
    await until(() => actorOf('g'));
    await settled('animations off: desktop and open', 'a', 'g');
    a.force_exit();
    await gone('animations off: close', 'g');
    iface.set_boolean('enable-animations', true);
    await until(() => st.enable_animations);

    // on and off leaves nothing behind
    const proto = Object.getPrototypeOf(Main.wm);
    const originals = () => [proto._minimizeWindowDone, proto._mapWindowDone, proto._sizeChangeWindowDone, proto._destroyWindowDone];
    ext._settings.set_boolean('module-motion', false);
    await sleep(200);
    const [plain, ui] = [originals(), Main.uiGroup.get_n_children()];
    for (let i = 0; i < 20; i++) {
        ext._settings.set_boolean('module-motion', true);
        await sleep(20);
        if (i % 4 === 0)
            find('a')[find('a').minimized ? 'unminimize' : 'minimize']();
        await sleep(20);
        ext._settings.set_boolean('module-motion', false);
        await sleep(20);
    }
    check('20 times on and off: every override is gone', originals().every((m, i) => m === plain[i]));
    check('and every actor', Main.uiGroup.get_n_children() === ui, `${Main.uiGroup.get_n_children()} ${ui}`);
    check('and the speed is the normal one', st.slow_down_factor === 1);
    if (find('a').minimized)
        find('a').unminimize();
    await settled('GNOME minimises and restores by itself again', 'a');
    find('a').minimize();
    await settled('GNOME minimises', 'a');
    check('Mutter was told of every end exactly once', !balance(), balance());
}
