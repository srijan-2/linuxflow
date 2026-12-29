// SPDX-License-Identifier: GPL-2.0-or-later
// Monitors: unplugging, one monitor, screen lock, switching off, bad settings (B4 to B6).
// Monitors are taken out of Mutter's layout and put back over D-Bus: all but the cable is real.
// run: SIZE=1920x1080,1280x720
// expect: what the monitors showed is unreadable
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import St from 'gi://St';

import {check, shot, sleep, until} from '../harness/lib.js';
import {active, at, find, go, wm} from './flow/client.js';
import {connectors, plug} from './monitors/displays.js';
import {focus, furnish, moveNext, mutter, next, now, ONLY, over, picture, setup, still, titles} from './monitors/setup.js';

export async function run() {
    const [A, B] = await connectors();
    const alone = {[A]: 0}, both = {[A]: 0, [B]: 1920};
    const layout = async wanted => {
        await plug(wanted);
        await sleep(1200);
    };

    // --- B5: one monitor
    Main.overview.hide(); // GNOME 46 trips when a monitor goes while it is open
    await until(() => !Main.overview.visible);
    await layout(alone);
    const {ext, module, settings} = await setup();
    await sleep(500);
    const untouched = () => mutter.get_user_value(ONLY) === null && settings.get_string('snapshot') === '';
    check('one monitor: nothing changed, nothing running', untouched() && !module().on && !module()._running && !module()._view);
    await layout(both);
    check('a second one is plugged in: it starts', module().on && !mutter.get_boolean(ONLY) && settings.get_string('snapshot') === 'unset');
    const show = i => module().shownOn(i).index();
    const client = await furnish();

    // --- B4
    await over(1);
    await next();
    await sleep(500);
    find('0b').maximize(3);
    find('1two').move_resize_frame(true, 2100, 120, 500, 380);
    find('1a').activate(now());
    await sleep(500);
    module().switchTo(1, at(1));
    await sleep(500);
    const homes = () => global.display.list_all_windows().filter(w => w.title).map(w => `${w.title} ${module().homeOf(w).index()}`).sort().join(', ');
    const before = [picture(0), picture(1), homes(), show(1)].join(' / ');
    const now1 = () => [picture(0), picture(1), homes(), show(1)].join(' / ');
    await shot('monitors-plug-1-before');
    await layout(alone);
    check('unplugged: each window is on its own workspace of the main monitor', active() === 0 && titles(0).split(' ').sort().join() === '0a,0b,1a,1b' &&
        find('1two').get_workspace() === at(1) && !module()._running, `${titles(0)} ${find('1two').get_workspace().index()}`);
    await shot('monitors-plug-2-unplugged');
    await go(1);
    check('and reachable there', titles(0).split(' ').sort().join() === '0two,1two', titles(0));
    await go(0);
    await layout(both);
    check('plugged in again: all as before', now1() === before, `${now1()} instead of ${before}`);
    await shot('monitors-plug-3-again');
    for (let i = 0; i < 3; i++) {
        await layout(alone);
        await layout(both);
    }
    check('three more times', now1() === before, `${now1()} instead of ${before}`);

    await layout(alone);
    find('1a').change_workspace(at(2)); // done with one monitor
    find('0two').change_workspace(at(3));
    client.tell('close', '1b');
    await sleep(500);
    await layout(both);
    check('what happened in between counts', module().homeOf(find('1a')) === at(2) && find('1a').get_monitor() === 1 &&
        module().homeOf(find('0two')) === at(3) && titles(1) === '1two', `${homes()} | ${titles(1)}`);
    await client.open('1b', '460x320');
    find('1b').move_to_monitor(1);
    find('1b').move_frame(true, 2100, 200);
    await sleep(300);
    module().switchTo(1, at(0));
    find('1a').change_workspace(wm.get_active_workspace());
    find('0two').change_workspace(at(1));
    module().switchTo(1, at(1));
    await sleep(500);

    // the main monitor goes: a laptop is closed
    const kept = [picture(0), titles(1)].join(' / ');
    await go(2);
    await layout({[B]: 0});
    check('the main one is unplugged: the other keeps its picture', titles(0).includes('1two') && !titles(0).includes('0a') && active() === 1, `${titles(0)} ${active()}`);
    await layout(both);
    check('and it comes back with what it showed', active() === 2 && titles(0) === '' && titles(1).includes('1two'), `${active()} ${titles(0)} | ${titles(1)}`);
    await go(0);
    check('its windows are where they were', [picture(0), titles(1)].join(' / ') === kept, `${[picture(0), titles(1)].join(' / ')} instead of ${kept}`);

    // another main monitor
    const pictures = [titles(0), titles(1)].join(' / ');
    await layout({[A]: 0, [B]: {x: 1920, primary: true}});
    check('another main monitor: both keep their picture', [titles(0), titles(1)].join(' / ') === pictures && active() === 1 && Main.layoutManager.primaryIndex !== 0,
        `${[titles(0), titles(1)].join(' / ')} instead of ${pictures}, ${active()}`);
    await layout(both);
    check('and back', [titles(0), titles(1)].join(' / ') === pictures && active() === 0, [titles(0), titles(1)].join(' / '));

    // --- B6: the screen lock turns extensions off and on again
    const lock = async () => {
        Main.sessionMode.pushMode('unlock-dialog');
        await until(() => !ext._modules, 5000);
        await sleep(300);
    };
    const unlock = async () => {
        Main.sessionMode.popMode('unlock-dialog');
        await until(() => ext._modules?.get('monitors'), 5000);
        await sleep(1200);
    };
    const locked = now1();
    const moved = [];
    const ids = global.display.list_all_windows().map(w => [w, w.connect('workspace-changed', () => moved.push(w.title))]);
    await still('locking and unlocking', 1, async () => {
        await lock();
        check('locked: GNOME’s setting stays, what is needed is written down', !mutter.get_boolean(ONLY) && settings.get_string('state').includes('"windows"') &&
            !settings.get_string('state').includes('1two'), settings.get_string('state'));
        await unlock();
    });
    check('unlocked: nothing moved', now1() === locked && !moved.length, `${moved} ${now1()}`);
    ids.forEach(([w, id]) => w.disconnect(id));
    await lock();
    await layout(alone);
    await unlock();
    check('unplugged while locked', titles(0).includes('1a') && find('1two').get_workspace() === at(1), `${titles(0)} ${find('1two').get_workspace().index()}`);
    await lock();
    await layout(both);
    await unlock();
    check('plugged in while locked', now1() === locked, `${now1()} instead of ${locked}`);

    await go(2);
    await lock();
    await layout({[B]: 0});
    await unlock();
    check('the main one unplugged while locked', active() === 1 && titles(0).includes('1two'), `${active()} ${titles(0)}`);
    await lock();
    await layout(both);
    await unlock();
    check('and plugged in while locked', active() === 2 && titles(1).includes('1two') && !titles(0), `${active()} ${titles(0)} | ${titles(1)}`);
    await go(0);
    check('all as before', now1() === locked, `${now1()} instead of ${locked}`);

    // unreadable settings
    for (const bad of ['{', '[]', '{"process":1}', JSON.stringify({process: new Gio.Credentials().get_unix_pid(), count: 4, active: 9, shown: 5})]) {
        await lock();
        settings.set_string('state', bad);
        await unlock();
        check(`a broken state (${bad.slice(0, 14)}) starts afresh`, module().on && titles(1).includes('1two'), titles(1));
    }

    // the user decides otherwise in GNOME's settings, and back
    mutter.set_boolean(ONLY, true);
    await sleep(500);
    check('workspaces on the main monitor only again: GNOME’s own behaviour', !module().on && !!find('1a').is_on_all_workspaces());
    await over(1);
    await next();
    await sleep(500);
    check('shortcuts are GNOME’s then', active() === 1);
    await go(0);
    mutter.set_boolean(ONLY, false);
    await sleep(500);
    check('and ours again', module().on && find('1a').get_workspace() === at(0));

    // --- B6: switched off
    const main = ext._settings;
    const off = async () => {
        main.set_boolean('module-monitors', false);
        await sleep(500);
    };
    const on = async () => {
        main.set_boolean('module-monitors', true);
        await until(() => module()?.on, 5000);
        await sleep(500);
    };
    module().switchTo(1, at(2));
    await sleep(400);
    await off();
    const free = () => global.display.list_all_windows().filter(w => w.title).every(w => w.is_on_all_workspaces() || w.get_workspace().index() >= 0);
    check('off: GNOME’s setting is as it was', untouched() && settings.get_string('state') === '' && free());
    check('and all windows of the second monitor are in view, as GNOME does it', titles(1).split(' ').length === 3, titles(1));
    for (const value of [true, false]) {
        mutter.set_boolean(ONLY, value);
        await on();
        module().switchTo(1, at(2));
        await sleep(300);
        await off();
        check(`a user who had chosen ${value} has it back`, mutter.get_user_value(ONLY)?.unpack() === value && free());
    }
    mutter.reset(ONLY);
    await on();
    mutter.set_boolean(ONLY, true);
    await sleep(300);
    await off();
    check('a choice made meanwhile is respected', mutter.get_boolean(ONLY) && settings.get_string('snapshot') === '');
    mutter.reset(ONLY);

    // what the module manager does after a crash or a failed start
    await on();
    module().constructor.giveBack(module()._context);
    check('given back after a crash', await until(untouched, 3000));
    await off();

    // what uninstall.sh would do, in a process of its own, after a crash
    await on();
    const script = `${GLib.get_user_data_dir()}/undo.js`;
    GLib.file_set_contents(script, `import Gio from 'gi://Gio';
        const {giveBack} = await import('${ext.dir.get_child('modules/monitors/setting.js').get_uri()}');
        const source = Gio.SettingsSchemaSource.new_from_directory('${ext.dir.get_child('schemas').get_path()}', Gio.SettingsSchemaSource.get_default(), false);
        giveBack(new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.spaces.monitors', false)}));`);
    const undo = Gio.Subprocess.new(['gjs', '-m', script], Gio.SubprocessFlags.NONE);
    await new Promise(r => undo.wait_async(null, r));
    await until(untouched, 3000);
    check('undone without the Shell', undo.get_successful() && untouched());
    await off();

    // --- another module that overrides the same method (Motion does) comes and goes in any order
    const gnome = Main.wm._workspaceAnimation, controller = gnome.constructor.prototype, stock = controller._prepareWorkspaceSwitch;
    const other = new InjectionManager();
    let called = 0;
    const override = () => other.overrideMethod(controller, '_prepareWorkspaceSwitch', original => function (...args) {
        called++;
        original.call(this, ...args);
    });
    const sliding = async () => {
        gnome.animateSwitch(0, 1, Meta.MotionDirection.RIGHT, () => {});
        const monitors = gnome._switchData.monitors.map(group => group.index).join();
        await until(() => !gnome._switchData);
        return `${monitors} ${called}`;
    };
    mutter.set_boolean(ONLY, false); // so that GNOME by itself slides both
    override();
    await on();
    const seen = [await sliding()];
    other.clear();
    seen.push(await sliding());
    override();
    seen.push(await sliding());
    await off();
    seen.push(await sliding());
    other.clear();
    seen.push(await sliding());
    check('another override comes and goes', seen.join() === '0 1,0 1,0 2,0,1 3,0,1 3' && controller._prepareWorkspaceSwitch === stock &&
        !Object.hasOwn(gnome, '_prepareWorkspaceSwitch'), seen.join(' | '));
    mutter.reset(ONLY);

    // --- leaves nothing behind; off in the middle of everything
    const count = () => [Main.uiGroup.get_n_children(), global.window_group.get_n_children(), Main.wm._workspaceAnimation._swipeTracker.enabled].join();
    const children = count();
    for (let i = 0; i < 20; i++) {
        main.set_boolean('module-monitors', true);
        await sleep(i % 5 * 30);
        main.set_boolean('module-monitors', false);
    }
    await sleep(500);
    check('20 times on and off leaves nothing', count() === children && untouched(), `${children} -> ${count()}`);
    const st = St.Settings.get();
    for (const middle of ['slide', 'swipe', 'overview', 'unplug']) {
        await on();
        module().switchTo(1, at(0));
        await sleep(400);
        const tracker = Main.wm._workspaceAnimation._swipeTracker;
        st.slow_down_factor = 20;
        if (middle === 'slide') {
            module().switchTo(1, at(1));
        } else if (middle === 'swipe') {
            tracker.emit('begin', 1);
            tracker.emit('update', 0.5);
        } else if (middle === 'overview') {
            Main.overview.show();
        } else {
            plug(alone);
        }
        await sleep(100);
        main.set_boolean('module-monitors', false);
        st.slow_down_factor = 1;
        if (middle === 'swipe')
            tracker.emit('end', 0, 0);
        await sleep(800);
        Main.overview.hide();
        check('the overview is closed', await until(() => !Main.overview.visible, 20000));
        await layout(both);
        check(`off in the middle of: ${middle}`, untouched() && free() && count() === children, `${count()} ${children}`);
        await over(0);
        await next();
        await sleep(500);
        check('GNOME switches as before', active() === 1);
        await go(0);
    }

    // --- without animations, big text, high contrast
    await on();
    st.inhibit_animations();
    new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_double('text-scaling-factor', 1.5);
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'}).set_boolean('high-contrast', true);
    await sleep(2000); // the panel grows, and with it what is maximised
    await over(1);
    await still('no animations', 0, next);
    check('it switches all the same', show(1) === 1 && !module()._view._group, show(1));
    find('1two').move_to_monitor(1);
    find('1two').activate(now());
    await sleep(400);
    check('a window is found on another workspace too', show(1) === 0 && focus() === '1two', `${show(1)} ${focus()}`);
    await moveNext();
    await sleep(300);
    await moveNext();
    await sleep(400);
    check('with a window too', show(1) === 2 && titles(1).endsWith('1two'), `${show(1)} ${titles(1)} | ${titles(0)} | ${find('1two').get_monitor()} ${focus()} ${homes()}`);
    await shot('monitors-plug-4-contrast');
    st.uninhibit_animations();
    client.quit();
}
