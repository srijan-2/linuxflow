// SPDX-License-Identifier: GPL-2.0-or-later
// Monitors with profiles, Flow and Tiling: what they save and do is about what the user sees.
// run: SIZE=1920x1080,1280x720
// expect: monitors could not start
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {check, pointer, sleep, until} from '../harness/lib.js';
import {active, at, find, go, wm} from './flow/client.js';
import {furnish, monitor, mutter, now, ONLY, over, setup, still, titles, visible} from './monitors/setup.js';
export async function run() {
    const {ext, module} = await setup('flow');
    await until(() => module()?.on);
    const client = await furnish();
    const show = i => module().shownOn(i).index();
    module().switchTo(1, at(1));
    await sleep(500);
    const {id} = ext._session.save(null, 'Two monitors');
    const saved = Object.fromEntries(ext._session._store.load(id).windows.map(w => [w.title, w.workspace]));
    check('a profile holds the workspaces the user sees', JSON.stringify(saved) === JSON.stringify({'0a': 0, '0b': 0, '0two': 1, '1a': 0, '1b': 0, '1two': 1}), JSON.stringify(saved));
    const restore = async () => { ext._session.restore(id); await until(() => !ext._session.running, 40000); await sleep(800); };
    const homes = () => ['0a', '0b', '0two', '1a', '1b', '1two'].map(t => `${t} ${module().homeOf(find(t)).index()} ${find(t).get_monitor()}`).join();
    const before = homes();
    await restore();
    check('restoring it changes nothing', homes() === before && ext._session.entries.every(e => e.status === 'exact'), homes() + JSON.stringify(ext._session.entries));
    find('1a').move_to_monitor(0);
    find('1two').change_workspace(at(3));
    await go(2);
    await restore();
    check('and puts things right from anywhere', homes() === before && ext._session.entries.every(e => e.status === 'exact'), homes() + JSON.stringify(ext._session.entries));
    await go(0);
    module().switchTo(1, at(0));
    find('1a').activate(now());
    await sleep(500);
    const {x, y} = find('1a').get_frame_rect();
    const {x: left, width} = monitor(1);
    await still('dragging a window over the edge of the second monitor', 0, async () => {
        await pointer.move(x + 200, y + 12);
        await pointer.button(true);
        await pointer.move(left + width - 1, y + 60, 15);
        await until(() => show(1) === 1, 3000);
        await pointer.move(left + width - 300, y + 90, 10);
        await pointer.button(false);
        await sleep(500);
    });
    check('it went to Two with the window', show(1) === 1 && active() === 0 && titles(1) === '1two 1a' && module().homeOf(find('1a')) === at(1), `${show(1)} ${active()} ${titles(1)}`);
    ext.getSettings('org.gnome.shell.extensions.spaces.flow').set_boolean('fullscreen-workspaces', true);
    client.tell('fullscreen', '1two');
    await sleep(1500);
    check('fullscreen on the second monitor makes no workspace', wm.n_workspaces === 4 && find('1two').is_fullscreen(), wm.n_workspaces);
    client.tell('unfullscreen', '1two');
    await sleep(800);
    // on the main monitor it does, and it goes again, although Mutter has the windows of the other monitor there as well
    await go(0);
    const settled = homes();
    for (const round of [1, 2]) {
        client.tell('fullscreen', '0a');
        check('fullscreen on the main monitor makes one', await until(() => wm.n_workspaces === 5, 5000));
        await sleep(1200);
        client.tell('unfullscreen', '0a');
        await until(() => wm.n_workspaces === 4, 5000);
        await sleep(800);
        check(`which is gone afterwards, round ${round}`, wm.n_workspaces === 4 && active() === 0 && homes() === settled, `${wm.n_workspaces} ${active()} ${homes()} not ${settled}`);
    }
    await client.open('video');
    client.tell('fullscreen', 'video');
    await until(() => wm.n_workspaces === 5, 5000);
    await sleep(1200);
    client.tell('close', 'video');
    await until(() => wm.n_workspaces === 4, 5000);
    await sleep(800);
    check('also when it is closed while fullscreen', wm.n_workspaces === 4 && active() === 0 && homes() === settled, `${wm.n_workspaces} ${active()} ${homes()} not ${settled}`);
    ext.getSettings('org.gnome.shell.extensions.spaces.flow').set_boolean('fullscreen-workspaces', false);
    await sleep(1000);

    // an app that belongs to Three, opened on the second monitor while that shows One
    module().switchTo(1, at(0));
    await go(1);
    const flow = ext._modules.get('flow');
    flow.toggleAssigned(Shell.WindowTracker.get_default().get_window_app(find('0a')), at(2));
    await over(1);
    await client.open('new');
    await sleep(900);
    check('an assigned app opens on its workspace there', module().homeOf(find('new')) === at(2) && find('new').get_monitor() === 1,
        `${module().homeOf(find('new')).index()} ${find('new').get_monitor()}`);
    check('and only that monitor goes along', show(1) === 2 && active() === 1, `${show(1)} ${active()}`);

    // a pair of tiles on the second monitor, while the main one switches
    ext._settings.set_boolean('module-tiling', true);
    await until(() => ext._modules.get('tiling'));
    const tiles = ext._modules.get('tiling')._tiles;
    module().switchTo(1, at(1));
    await sleep(500);
    const pair = visible(1);
    tiles.tile(pair[0], [0, 0, 0.5, 1]);
    tiles.tile(pair[1], [0.5, 0, 1, 1]);
    await sleep(1000);
    check('two tiles are a group', tiles.group(pair[0])?.size === 2);
    await go(3);
    await go(0);
    await sleep(500);
    check('and stay one when the main monitor switches', tiles.group(pair[0])?.size === 2 && pair.every(w => tiles.isShown(w)),
        tiles.group(pair[0])?.size);
    pair[0].change_workspace(at(3));
    await sleep(500);
    check('one that is sent away leaves the group', !tiles.group(pair[1]));

    // two swipes, the second while the first has still to come to rest
    module().switchTo(1, at(0));
    await sleep(800);
    const tracker = Main.wm._workspaceAnimation._swipeTracker;
    const swipe = async () => {
        tracker.emit('begin', 1);
        const group = module()._view._group, points = group.getSnapPoints(), from = group.progress;
        tracker.emit('update', from + 0.6 * (points[1] - points[0]));
        await sleep(30);
        tracker.emit('end', 600, from + (points[1] - points[0]));
    };
    await swipe();
    await sleep(60);
    await swipe();
    await sleep(1500);
    check('two quick swipes go two workspaces', show(1) === 2, show(1));

    // GNOME draws workspaces in another way than this knows
    const gnome = Main.wm._workspaceAnimation;
    const real = gnome._swipeTracker;
    ext._settings.set_boolean('module-monitors', false);
    await sleep(500);
    const own = ext.getSettings('org.gnome.shell.extensions.spaces.monitors');
    gnome._swipeTracker = null;
    ext._settings.set_boolean('module-monitors', true);
    await sleep(1000);
    check('it cannot start: the user is told and nothing is changed', ext._modules.errors.has('monitors') && !module() &&
        mutter.get_user_value(ONLY) === null && own.get_string('snapshot') === '');
    gnome._swipeTracker = real;
    client.quit();
}
