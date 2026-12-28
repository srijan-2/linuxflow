// SPDX-License-Identifier: GPL-2.0-or-later
// Monitors: every monitor shows a workspace of its own (B1 to B3), with real windows, keyboard and mouse.
// run: SIZE=1920x1080,1280x720
// run: SIZE=1280x720,1280x720,1024x768
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, frameTimes, log, pointer, press, shot, sleep, until} from '../harness/lib.js';
import {active, at, find, go, wm} from './flow/client.js';
import {focus, furnish, monitor, moveNext, movePrevious, mutter, next, now, ONLY, over, picture, previous, setup, still, titles} from './monitors/setup.js';

export async function run() {
    const three = Main.layoutManager.monitors.length > 2;
    check('GNOME starts with workspaces on the main monitor only', mutter.get_boolean(ONLY));
    const {ext, module} = await setup();
    await until(() => module()?.on);
    check('it runs and GNOME has workspaces on all monitors', module()?.on && !mutter.get_boolean(ONLY));
    const client = await furnish();
    const show = i => module().shownOn(i).index();
    check('furnished', titles(0) === '0a 0b' && titles(1) === '1a 1b', `${titles(0)} | ${titles(1)}`);
    if (!three)
        await shot('monitors-1-start');

    // --- B1, B2: a switch on the second monitor
    find('1b').activate(now());
    await over(1);
    await still('second monitor to Two', 0, next);
    check('it shows Two', titles(1) === '1two' && show(1) === 1 && active() === 0, `${titles(1)} ${show(1)} ${active()}`);
    check('with the focus', focus() === '1two', focus());
    if (!three)
        await shot('monitors-2-second-on-two');
    await next();
    await sleep(500);
    check('Three is empty, nothing has the focus', titles(1) === '' && titles(0) === '0a 0b' && focus() === 'none', `${titles(1)} ${focus()}`);
    await previous();
    await previous();
    await sleep(500);
    check('and back, in the same order', titles(1) === '1a 1b' && focus() === '1b', `${titles(1)} ${focus()}`);
    await previous();
    await sleep(400);
    check('nothing before the first', show(1) === 0 && titles(1) === '1a 1b');

    // a switch on the main monitor
    await over(1);
    await next();
    await sleep(400);
    await over(0);
    await still('main monitor to Two', 1, next);
    check('the main one shows Two, as the second does', active() === 1 && titles(0) === '0two' && titles(1) === '1two', `${titles(0)} | ${titles(1)}`);
    check('focus on the main monitor', focus() === '0two', focus());
    await still('main monitor to Three', 1, next);
    check('main one empty: the focus goes to what is visible, as in GNOME', titles(0) === '' && titles(1) === '1two' && focus() === '1two', `${titles(0)} ${focus()}`);
    if (three)
        check('the third never moved', titles(2) === '2a 2b' && show(2) === 0, titles(2));
    await still('main monitor back to One', 1, () => go(0));
    check('everything is where it was', titles(0) === '0a 0b' && titles(1) === '1two', `${titles(0)} | ${titles(1)}`);

    // --- by number, by scrolling
    await over(1);
    for (const [name, handler] of [['switch-to-workspace-1', 0], ['switch-to-workspace-last', 3], ['switch-to-workspace-2', 1]]) {
        module()._onKey(global.display, null, {get_name: () => name});
        await sleep(300);
        check(name, show(1) === handler && active() === 0, show(1));
    }
    const wheel = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const keys = Clutter.get_default_backend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const scroll = async direction => {
        keys.notify_keyval(Clutter.get_current_event_time(), Clutter.KEY_Super_L, Clutter.KeyState.PRESSED);
        await sleep(50);
        wheel.notify_discrete_scroll(Clutter.get_current_event_time(), direction, Clutter.ScrollSource.WHEEL);
        await sleep(50);
        keys.notify_keyval(Clutter.get_current_event_time(), Clutter.KEY_Super_L, Clutter.KeyState.RELEASED);
        await sleep(500);
    };
    await scroll(Clutter.ScrollDirection.UP);
    check('Super and the wheel over the second monitor', show(1) === 0 && active() === 0, `${show(1)} ${active()}`);
    await scroll(Clutter.ScrollDirection.DOWN);
    await over(0);
    await scroll(Clutter.ScrollDirection.DOWN);
    check('and over the main one', show(1) === 1 && active() === 1, `${show(1)} ${active()}`);
    await scroll(Clutter.ScrollDirection.UP);
    if (Main.overview.visible) {
        Main.overview.hide();
        await until(() => !Main.overview.visible);
    }

    // --- swipes: GNOME's tracker, its signals sent by hand
    const tracker = Main.wm._workspaceAnimation._swipeTracker;
    await still('a swipe on the second monitor', 0, async () => {
        tracker.emit('begin', 1);
        for (const p of [1.2, 1.5, 1.9])
            tracker.emit('update', p);
        await sleep(100);
        if (!three)
            await shot('monitors-3-swipe');
        tracker.emit('end', 200, 2);
        await sleep(500);
    });
    check('it went to Three', show(1) === 2 && active() === 0 && !module()._view._group, `${show(1)} ${active()}`);
    tracker.emit('begin', 1);
    tracker.emit('update', 1.6);
    tracker.emit('end', 200, 2);
    await sleep(500);
    check('a swipe taken back changes nothing', show(1) === 2);
    await still('a swipe on the main monitor', 1, async () => {
        tracker.emit('begin', 0);
        tracker.emit('update', 0.6);
        await sleep(100);
        tracker.emit('end', 200, 1);
        await sleep(500);
    });
    check('it is GNOME’s own', active() === 1 && show(1) === 2, `${active()} ${show(1)}`);
    await go(0);
    module().switchTo(1, at(0));
    await sleep(400);

    // --- windows go along: Ctrl+Shift+Alt+arrow
    find('1a').activate(now());
    await sleep(200);
    await over(0); // moving goes by the window, not the pointer
    await still('taking a window to the next workspace', 0, moveNext);
    check('it is there, on top of what was there', titles(1) === '1two 1a' && show(1) === 1 && focus() === '1a', `${titles(1)} ${show(1)} ${focus()}`);
    await movePrevious();
    await sleep(500);
    check('and back', titles(1) === '1b 1a' && focus() === '1a', titles(1));

    // --- B3: to another monitor, which shows something else
    module().switchTo(1, at(2));
    await go(1);
    find('0two').activate(now());
    await sleep(200);
    find('0two').move_to_monitor(1);
    await sleep(500);
    check('moved over by shortcut, it is on the workspace shown there', titles(1) === '0two' && module().homeOf(find('0two')) === at(2),
        `${titles(1)} ${module().homeOf(find('0two')).index()}`);
    await still('main monitor to One, with the guest', 1, () => go(0));
    const {x, y} = find('0two').get_frame_rect();
    const main = monitor(0);
    await pointer.move(x + 200, y + 12);
    await pointer.button(true);
    await pointer.move(main.x + 700, main.y + 300, 20);
    await pointer.button(false);
    await sleep(500);
    check('dragged with the mouse to the main one, it joins One', titles(0).endsWith('0two') && module().homeOf(find('0two')) === at(0) && titles(1) === '',
        `${titles(0)} | ${titles(1)}`);
    find('0two').change_workspace(at(1));
    await sleep(300);

    // --- Alt+Tab to a window that is out of sight on the second monitor
    module().switchTo(1, at(0));
    await go(2);
    module().switchTo(1, at(3));
    await sleep(400);
    for (const [title, shown] of [['1b', 0], ['1two', 1], ['1a', 0]]) {
        await still(`activating ${title}`, 0, () => Main.activateWindow(find(title)));
        check(`${title} is in view and has the focus, the main monitor stayed`, titles(1).split(' ').at(-1) === title && focus() === title &&
            show(1) === shown && active() === 2, `${titles(1)} ${focus()} ${show(1)} ${active()}`);
    }
    Main.activateWindow(find('0a'));
    await sleep(500);
    check('a hidden one on the main monitor is GNOME’s business', active() === 0 && focus() === '0a' && titles(1).endsWith('1a'), `${active()} ${focus()}`);
    await press(Clutter.KEY_Super_L, Clutter.KEY_Tab);
    await sleep(300);

    // --- new windows, dialogs, always on top, sticky, minimised
    module().switchTo(1, at(2));
    await over(1);
    await sleep(300);
    const fresh = await client.open('new', '300x200');
    check('a new window opens on the workspace the monitor shows', titles(1) === 'new' && module().homeOf(fresh) === at(2), `${titles(1)} ${fresh.get_monitor()}`);
    client.tell('dialog', 'dialog', 'new');
    await client.shown('dialog');
    fresh.make_above();
    module().switchTo(1, at(1));
    await sleep(400);
    check('its dialog goes with it', titles(1) === '1two', titles(1));
    module().switchTo(1, at(2));
    await sleep(400);
    check('and comes back, on top', titles(1) === 'new dialog' && fresh.is_above(), titles(1));
    client.tell('close', 'dialog');
    fresh.stick();
    await sleep(300);
    module().switchTo(1, at(0));
    await sleep(400);
    check('a pinned one stays', titles(1).includes('new') && titles(1).includes('1a'), titles(1));
    fresh.unstick();
    await sleep(300);
    module().switchTo(1, at(1));
    await sleep(300);
    check('until it is released', titles(1) === '1two', titles(1));
    module().switchTo(1, at(0));
    find('1b').minimize();
    await sleep(500);
    module().switchTo(1, at(1));
    await sleep(300);
    module().switchTo(1, at(0));
    await sleep(300);
    check('minimised stays minimised', find('1b').minimized && !titles(1).includes('1b') && titles(1).includes('1a'), titles(1));
    find('1b').unminimize();
    client.tell('close', 'new');
    await sleep(500);

    // --- workspaces change while the two differ
    module().switchTo(1, at(1));
    await sleep(400);
    await still('workspaces are reordered', 1, () => ext._workspaces.move(1, 3));
    check('each window kept its workspace', module().homeOf(find('0two')) === at(3) && show(1) === 3, show(1));
    ext._workspaces.move(3, 1);
    await sleep(300);
    ext._workspaces.create();
    await sleep(600);
    check('a new workspace: only the main monitor goes there', active() === 4 && titles(1) === '1two' && show(1) === 1, `${active()} ${titles(1)}`);
    await still('it is deleted again', 1, () => ext._workspaces.remove(4));
    await go(0);
    ext._workspaces.remove(1); // the one the second monitor shows
    await sleep(600);
    check('the shown one is deleted: its windows stay and join the one before', titles(1).split(' ').sort().join() === '1a,1b,1two' && show(1) === 0 && titles(0).includes('0two'),
        `${titles(1)} | ${titles(0)}`);
    ext._workspaces.create();
    await sleep(500);
    ext._workspaces.move(3, 1);
    ext._workspaces.rename(at(1), 'Two');
    await go(0);
    find('1two').change_workspace(at(1));
    find('0two').change_workspace(at(1));
    await sleep(300);

    // --- overview
    module().switchTo(1, at(1));
    await sleep(400);
    Main.overview.show();
    await sleep(1200);
    const seen = () => {
        const views = Main.overview._overview.controls._workspacesDisplay._workspacesViews;
        return views[1].getActiveWorkspace()._windows.map(w => w.metaWindow.title).sort().join(' ');
    };
    check('overview: the second monitor shows its windows only', seen() === '1two', seen());
    if (!three)
        await shot('monitors-4-overview');
    await over(1);
    await previous();
    await sleep(600);
    check('and follows a switch', seen() === '1a 1b' && show(1) === 0 && Main.overview.visible, seen());
    await over(0);
    await next();
    await sleep(600);
    check('the main one too, by itself', active() === 1 && seen() === '1a 1b', `${active()} ${seen()}`);
    if (!three)
        await shot('monitors-5-overview-after');
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    await go(0);

    if (three) {
        await over(2);
        const others = [picture(0), picture(1)].join();
        await next();
        await sleep(400);
        await next();
        await sleep(400);
        check('the third goes its own way', show(2) === 2 && titles(2) === '' && [picture(0), picture(1)].join() === others, `${show(2)} ${titles(2)}`);
        await still('main monitor with all three apart', 1, () => go(3));
        check('three different ones', active() === 3 && show(1) === 0 && show(2) === 2 && titles(0) === '' && titles(1).length === 5 && titles(2) === '',
            `${titles(0)} | ${titles(1)} | ${titles(2)}`);
        await shot('monitors-6-three');
        return;
    }

    // --- what twenty windows cost
    module().switchTo(1, at(0));
    await sleep(500);
    for (let i = 0; i < 14; i++) {
        const window = await client.open(`x${i}`, '300x200');
        window.move_to_monitor(i % 2);
        if (i % 4 > 1)
            window.change_workspace(at(1));
    }
    await sleep(500);
    const count = global.display.list_all_windows().length;
    for (const [name, i] of [['second', 1], ['main', 0]]) {
        await over(i);
        const spent = [];
        const settle = module().settle;
        module().settle = function () {
            const t = Date.now();
            settle.call(this);
            spent.push(Date.now() - t);
        };
        const {frames, median, p95, max} = await frameTimes(async () => {
            for (let n = 0; n < 6; n++) {
                await (n % 2 ? previous : next)();
                await sleep(500);
            }
        });
        delete module().settle;
        log(`${count} windows, 6 switches on the ${name} monitor: frames ${frames}, median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)}, ` +
            `slowest ${max.toFixed(1)}; rearranging took at most ${Math.max(...spent)} ms`);
        check(`rearranging ${count} windows fits in a frame (${name})`, Math.max(...spent) < 16, spent.join());
    }
    client.quit();
}
