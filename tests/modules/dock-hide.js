// When the dock is there: windows in the way, pushing against the edge, fullscreen, overview, the space it keeps.
// run: KILL=400
// run: SIZE=1280x720,1280x720 KILL=400
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, log, pointer, shot, sleep, until} from '../harness/lib.js';
import {at, find, icon, place, setup, start} from './dock/apps.js';

const [W, H] = env('SIZE')[0].split('x').map(Number);

export async function run() {
    const {settings, dock} = await setup(['Files', 'Web', 'Calc']);
    const bar = () => dock._bar;
    const there = () => bar()._shown && bar()._slider.visible && bar()._slider.translation_x === 0 && bar()._slider.translation_y === 0;
    const gone = () => !bar()._shown && !bar()._slider.visible;
    const rest = () => pointer.move(W / 2, H / 2);
    const mouse = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    // a real push: many small steps that go on after the edge is reached
    const push = async (dx, dy, steps = 40) => {
        for (let i = 0; i < steps; i++) {
            mouse.notify_relative_motion(GLib.get_monotonic_time(), dx, dy);
            await sleep(12);
        }
    };
    // what a click at this point would reach: a window, or something of the Shell
    const under = (x, y) => {
        let actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        const found = actor;
        for (; actor; actor = actor.get_parent()) {
            if (actor === global.window_group)
                return 'window';
        }
        return found.toString();
    };

    check('nothing in the way: it is there', await until(there));
    await start('Files');
    const w = find('Files 1');
    const full = () => {
        const a = w.get_work_area_current_monitor();
        return `${a.x},${a.y},${a.width},${a.height}`;
    };
    const everything = full();
    w.move_frame(true, 40, 60);
    await sleep(400);
    check('a window elsewhere does not matter', there());

    // the default: away when a window needs the space
    w.move_frame(true, W / 2 - 200, H - 410);
    check('a window over it sends it away', await until(gone, 3000));
    check('and gets every click there', under(W / 2, H - 30) === 'window', under(W / 2, H - 30));
    w.minimize();
    check('minimised, it is back', await until(there, 3000));
    w.unminimize();
    await until(gone, 3000);
    at(1).activate(global.get_current_time());
    check('another workspace, empty: it is there', await until(there, 3000));
    at(0).activate(global.get_current_time());
    check('back again: away', await until(gone, 3000));

    // pushing against the edge
    await rest();
    await push(0, 5, 20);
    check('moving towards the edge is not enough', gone());
    await pointer.move(W / 2, H / 2);
    await pointer.button(true);
    await pointer.move(W / 2, H - 5, 5);
    await push(0, 4, 60);
    check('not while something is being dragged', gone());
    await pointer.button(false);
    await pointer.move(W / 2, H - 5);
    await push(0, 4, 60);
    check('pushing against the edge brings it', await until(there, 2000), `${global.get_pointer()}`);
    await sleep(1500);
    check('it stays while the pointer is on it', there() && bar()._hit.hover, `${global.get_pointer()} ${bar()._hit.hover}`);
    await shot(`dock-over-window-${env('SIZE')[0]}`);
    await rest();
    check('and goes when the pointer leaves', await until(gone, 2000));
    await pointer.move(W / 2, H - 5);
    await push(0, 4, 60);
    await until(there, 2000);
    await pointer.click(...place(dock, 'Web'));
    check('what it is for: a click on an icon works', await until(() => find('Web 1'), 15000));
    await rest();
    await sleep(500);
    find('Web 1').delete(global.get_current_time());
    await until(() => !find('Web 1'));

    // fullscreen
    w.make_fullscreen();
    await until(() => Main.layoutManager.primaryMonitor.inFullscreen);
    await sleep(300);
    check('fullscreen: gone, and no edge to push', !bar()._root.visible && !bar()._edge);
    await pointer.move(W / 2, H - 5);
    await push(0, 4, 60);
    check('pushing does nothing there', !bar()._root.visible && under(W / 2, H - 10) === 'window', under(W / 2, H - 10));
    w.unmake_fullscreen();
    await until(() => !Main.layoutManager.primaryMonitor.inFullscreen);
    await sleep(300);

    // always there
    settings.set_string('visibility', 'always');
    check('always: there over the window', await until(there, 2000));
    w.maximize(Meta.MaximizeFlags.BOTH);
    await sleep(800);
    const max = () => w.get_frame_rect();
    const surface = () => {
        const a = bar()._shape.get_transformed_extents();
        return {x1: a.origin.x, y1: a.origin.y, x2: a.origin.x + a.size.width, y2: a.origin.y + a.size.height};
    };
    check('and a maximised window leaves it its space', max().y + max().height <= surface().y1 && max().width === W,
        `${max().y + max().height} ${surface().y1}`);
    await shot(`dock-always-${env('SIZE')[0]}`);
    for (const side of ['left', 'right']) {
        settings.set_string('position', side);
        await until(() => dock._bar && there());
        await sleep(500);
        check(`${side}: also`, side === 'left' ? max().x >= surface().x2 : max().x + max().width <= surface().x1,
            `${max().x} ${max().width} ${JSON.stringify(surface())}`);
        settings.set_string('visibility', 'hide');
        check(`${side}: hidden, the space is given back`, await until(() => gone() && full() === everything && max().width === W, 3000), full());
        await pointer.move(side === 'left' ? 5 : W - 5, H / 2);
        // with a second screen on the right, the push is against the border between them
        await push(side === 'left' ? -4 : 4, 0, 60);
        check(`${side}: pushing brings it`, await until(there, 2000), `${global.get_pointer()}`);
        await rest();
        check(`${side}: and it goes`, await until(gone, 2500));
        settings.set_string('visibility', 'always');
        await until(there, 2000);
    }
    settings.set_string('position', 'bottom');

    // always away
    settings.set_string('visibility', 'hide');
    w.minimize();
    check('only when asked for: away although nothing is in the way', await until(gone, 3000));
    Main.ctrlAltTabManager.focusGroup(Main.ctrlAltTabManager._items.find(i => i.name === 'Dock'), global.get_current_time());
    check('the keyboard brings it, too', await until(there, 2000) && bar()._hit.contains(global.stage.key_focus));
    global.stage.set_key_focus(null);
    check('and it goes with the focus', await until(gone, 2500));
    settings.reset('visibility');
    await until(there, 2000);

    // there and away again before it has arrived
    for (let i = 0; i < 6; i++) {
        i % 2 ? w.unminimize() : w.minimize();
        await sleep(40);
    }
    w.unminimize();
    w.unmaximize(Meta.MaximizeFlags.BOTH);
    w.move_frame(true, 40, 60);
    check('changing its mind on the way ends right', await until(there, 3000));
    log('note: size', env('SIZE').join('+'));
}
