// SPDX-License-Identifier: GPL-2.0-or-later
// Motion, the rest: workspace switching by key and finger, overview, menus, notifications, app launch, preferences.
// run: SIZE=1920x1080
// run: SIZE=1920x1080,1280x720
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {PopupAnimation} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, press, shot, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';

const st = St.Settings.get();
const wm = global.window_manager;
const SLOW = 30; // see motion.js
const controller = Main.wm._workspaceAnimation;
const ws = global.workspace_manager;
const go = i => ws.get_workspace_by_index(i).activate(global.get_current_time());
const groups = () => controller._switchData?.monitors ?? [];
const near = (a, b, by) => Math.abs(a - b) <= by;

export async function run({openWindow, windows}) {
    const ext = await spaces('motion');
    const settings = ext.getSettings('org.gnome.shell.extensions.spaces.motion');
    const module = () => ext._modules?.get('motion');
    Main.overview.hide();
    await until(() => !Main.overview.visible);
    while (ws.n_workspaces < 4)
        ws.append_new_workspace(false, global.get_current_time());
    let [asked, told] = [0, 0];
    wm.connect('switch-workspace', () => asked++);
    const completed = wm.completed_switch_workspace;
    wm.completed_switch_workspace = function () {
        told++;
        completed.call(this);
    };
    ['a', 'b', 'sticky'].forEach(openWindow);
    await until(() => windows().length === 3 && windows().every(w => w.get_compositor_private()?.visible));
    await sleep(500);
    const win = t => windows().find(w => w.title === t);
    win('b').change_workspace_by_index(1, false);
    win('sticky').stick();
    win('sticky').move_frame(true, 900, 500);
    await sleep(300);

    const settled = async (name, at) => {
        st.slow_down_factor = 1;
        await until(() => !controller._switchData, 60000);
        await sleep(300);
        const bad = windows().filter(w => {
            const a = w.get_compositor_private();
            return a.opacity !== 255 || a.scale_x !== 1 || a.translation_x || a.get_effects().length ||
                a.visible !== w.located_on_workspace(ws.get_active_workspace());
        }).map(w => w.title).join();
        check(name, !controller._switchData && ws.get_active_workspace_index() === at && asked === told && !bad &&
            controller._swipeTracker.enabled, `at ${ws.get_active_workspace_index()}, ${asked}:${told}, ${bad}`);
    };
    // where each group is, as a workspace number
    const place = group => {
        const points = group.getSnapPoints(), numbers = group._workspaceGroups.map(g => g.workspace.index());
        const i = Math.min(Math.floor(group.progress), points.length - 2);
        return numbers[i] + (group.progress - points[i]) / (points[i + 1] - points[i]) * (numbers[i + 1] - numbers[i]);
    };

    const onlyPrimary = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    for (const only of Main.layoutManager.monitors.length > 1 ? [true, false] : [true]) {
        onlyPrimary.set_boolean('workspaces-only-on-primary', only);
        await sleep(300);
        const label = `${Main.layoutManager.monitors.length} monitor(s)${only ? ', only on the primary' : ''}: `;
        go(0);
        await settled(`${label}start`, 0);

        st.slow_down_factor = SLOW;
        go(1);
        await until(() => groups().length && groups()[0].progress > 0.1);
        check(`${label}one group for each monitor with workspaces`, groups().length === (only ? 1 : Main.layoutManager.monitors.length), groups().length);
        const [from, to] = groups()[0]._workspaceGroups;
        check(`${label}the one that leaves goes back, the other comes forward`, from.scale_x < 1 && to.scale_x < 1 && to.scale_x < from.scale_x === place(groups()[0]) < 0.5,
            `${from.scale_x} ${to.scale_x} at ${place(groups()[0])}`);
        check(`${label}they meet at the edge between them`, from.pivot_point.x === 1 && to.pivot_point.x === 0);
        const sticky = groups()[0].get_children().at(-1);
        check(`${label}a window on all workspaces stays where it is`, sticky.scale_x === 1 && sticky.get_n_children() === 1, sticky.get_n_children());
        if (only)
            await shot(`motion-switch-${Main.layoutManager.monitors.length}`);
        const seen = groups().map(place);
        go(2);
        await until(() => groups().length);
        const now = groups().map(place);
        check(`${label}a second switch goes on from there`, seen.every((p, i) => p > 0.05 && near(p, now[i], 0.2)), `${seen} ${now}`);
        go(1);
        await sleep(200);
        go(0);
        await settled(`${label}back and forth`, 0);
        for (let i = 1; i < 12; i++) {
            go(i % 4);
            await sleep(i * 9);
        }
        await settled(`${label}many in quick succession`, 3);
        go(0);
        await settled(`${label}and back over three`, 0);

        // the finger: GNOME's tracker emits, we only look
        const tracker = controller._swipeTracker;
        const points = [];
        const confirm = tracker.confirmSwipe;
        tracker.confirmSwipe = (...args) => points.push(args);
        tracker.emit('begin', Main.layoutManager.primaryIndex);
        const exact = [];
        for (const p of [0.1, 0.35, 0.6, 1.2, 0.8]) {
            tracker.emit('update', p);
            exact.push(groups().every(g => near(g.progress, p, 0.002)));
        }
        check(`${label}follows the finger exactly`, exact.every(Boolean), exact.join());
        const main = groups()[0]._workspaceGroups;
        check(`${label}only what is in view is drawn with depth`, main.map(g => g.get_effect('spaces-depth').enabled).join() === 'true,true,false,false',
            main.map(g => g.get_effect('spaces-depth').enabled).join());
        tracker.emit('end', 200, 1);
        await settled(`${label}and settles`, 1);
        tracker.emit('begin', Main.layoutManager.primaryIndex);
        tracker.emit('update', 1.4);
        st.slow_down_factor = SLOW;
        tracker.emit('end', 200, 2);
        await sleep(200);
        tracker.emit('begin', Main.layoutManager.primaryIndex);
        tracker.emit('update', 1.5);
        tracker.emit('end', 200, 0);
        await settled(`${label}caught again while settling`, 0);
        delete tracker.confirmSwipe;
        check(`${label}GNOME's tracker is as it was`, tracker.confirmSwipe === confirm);
    }
    onlyPrimary.reset('workspaces-only-on-primary');

    // off in the middle
    st.slow_down_factor = SLOW;
    go(1);
    await until(() => groups().length);
    settings.set_boolean('workspaces', false);
    check('left to GNOME in the middle: no trace on the workspaces', groups()[0]._workspaceGroups.every(g =>
        g.scale_x === 1 && !g.get_effects().length) && !Object.hasOwn(groups()[0], 'ease_property'));
    await settled('and it arrives', 1);
    st.slow_down_factor = SLOW;
    go(0);
    await until(() => groups().length);
    check('GNOME switches alone', groups()[0]._workspaceGroups.every(g => !g.get_effects().length));
    settings.reset('workspaces');
    go(1);
    await settled('on again in the middle', 1);
    st.slow_down_factor = SLOW;
    go(0);
    await until(() => groups().length);
    await toggle(SPACES, false);
    await toggle(SPACES);
    await until(() => module());
    await settled('locked in the middle', 0);
    win('b').kill();
    st.slow_down_factor = SLOW;
    go(1);
    await sleep(150);
    await settled('a client dies during a switch', 1);
    go(0);
    await settled('back', 0);

    // overview, and workspaces made and removed in it
    for (let i = 0; i < 3; i++) {
        Main.overview.show();
        await sleep(i * 30);
        Main.overview.hide();
        await sleep(i * 30);
    }
    Main.overview.show();
    await until(() => Main.overview.visible && !Main.overview.animationInProgress);
    check('overview opens', Main.overview._overview.controls._stateAdjustment.value === 1);
    const strip = Main.overview._overview.controls._thumbnailsBox;
    ext._workspaces.create();
    check('a new workspace appears', await until(() => strip._thumbnails.length === 5 && strip._thumbnails.every(t => t.state === 1), 3000) || strip._thumbnails.length === 5,
        strip._thumbnails.map(t => t.state).join());
    ext._workspaces.remove(4);
    check('and goes', await until(() => strip._thumbnails.length === 4, 3000), strip._thumbnails.length);
    Main.overview.hide();
    check('overview closes', await until(() => !Main.overview.visible));

    // menus
    const {menu} = Main.panel.statusArea.quickSettings;
    const box = menu._boxPointer;
    st.slow_down_factor = SLOW;
    menu.open(PopupAnimation.FULL);
    await until(() => box.scale_x > 0.941, 3000);
    check('a menu grows out of its arrow', box.scale_x < 1 && box.pivot_point.y === 0 && box.pivot_point.x > 0.5, `${box.scale_x} ${box.pivot_point.x}`);
    const size = box.scale_x;
    menu.close(PopupAnimation.FULL);
    await sleep(100);
    menu.open(PopupAnimation.FULL);
    await sleep(20);
    check('opened while closing: no jump', box.scale_x >= size - 0.04, `${size} ${box.scale_x}`);
    st.slow_down_factor = 1;
    await until(() => !box._muteInput, 15000);
    check('open', box.scale_x === 1 && box.opacity === 255, `${box.scale_x} ${box.opacity}`);
    await press(Clutter.KEY_Escape);
    check('closes with Escape', await until(() => !box.visible));
    check('and is ready for GNOME', box.scale_x === 1 && box.translation_y === 0, box.scale_x);
    st.slow_down_factor = SLOW;
    menu.open(PopupAnimation.FULL);
    await sleep(100);
    settings.set_boolean('popups', false);
    st.slow_down_factor = 1;
    await until(() => !box._muteInput, 15000);
    check('left to GNOME while opening', box.scale_x === 1 && box.opacity === 255, box.scale_x);
    menu.close(PopupAnimation.FULL);
    await until(() => !box.visible);
    menu.open(PopupAnimation.FULL);
    await sleep(300);
    check('GNOME opens it alone', box.scale_x === 1 && box.opacity === 255);
    menu.close(PopupAnimation.FULL);
    await until(() => !box.visible);
    settings.reset('popups');

    // notifications
    st.slow_down_factor = SLOW;
    const bin = Main.messageTray._bannerBin;
    Main.notify('Motion', 'A test');
    await until(() => Main.messageTray._banner && bin.get_transition('y'));
    check('a notification comes out of the panel', bin.y < 0 && bin.get_transition('y').progress_mode === Clutter.AnimationMode.EASE_OUT_CUBIC);
    st.slow_down_factor = 1;
    await until(() => bin.y === 0);
    Main.messageTray._expireNotification();
    check('and goes again', await until(() => !Main.messageTray._banner));

    // starting an app
    const launch = () => module()._running.get('launch')[0];
    const system = Shell.AppSystem.get_default();
    Gio.Subprocess.new(['dbus-update-activation-environment', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland'],
        Gio.SubprocessFlags.NONE).wait(null);
    const app = ['org.gnome.TextEditor', 'org.gnome.Calculator', 'org.gnome.clocks', 'org.gnome.font-viewer', 'org.gnome.eog', 'org.gnome.Nautilus']
        .map(id => system.lookup_app(`${id}.desktop`)).find(Boolean);
    check('an app to start', !!app);
    app.activate();
    check('something moves within 100 ms', await until(() => launch()._lume?.get_transition('translation-x'), 100));
    check('under the workspace name', !!launch()._lume && near(launch()._lume.y, ext._indicator.get_transformed_position()[1] + ext._indicator.height - 3, 1));
    await shot('motion-launch');
    check('until its window is there', await until(() => app.state === Shell.AppState.RUNNING && !launch()._lume, 20000), app.state);
    app.get_windows().forEach(w => w.kill());
    await until(() => app.state === Shell.AppState.STOPPED);
    const fake = {state: Shell.AppState.STARTING};
    launch()._changed(fake);
    launch()._changed({state: Shell.AppState.STARTING});
    launch()._changed(Object.assign(fake, {state: Shell.AppState.RUNNING}));
    check('it stays while another app is starting', !!launch()._lume);
    const lume = launch()._lume;
    let destroyed = false;
    lume.connect('destroy', () => (destroyed = true));
    settings.set_boolean('launch', false);
    check('off: gone', destroyed);
    settings.reset('launch');

    // its page in the preferences, filled as prefs.js does
    const dir = Main.extensionManager.lookup(SPACES).dir.get_path();
    const file = Gio.File.new_for_path(`${GLib.get_tmp_dir()}/motion-page-${GLib.random_int()}.js`);
    file.replace_contents(`import Adw from 'gi://Adw?version=1'; import Gio from 'gi://Gio'; import GLib from 'gi://GLib';
        import {fill} from 'file://${dir}/prefs/motion.js';
        Adw.init();
        const source = Gio.SettingsSchemaSource.new_from_directory('${dir}/schemas', Gio.SettingsSchemaSource.get_default(), false);
        const page = new Adw.PreferencesPage();
        fill(page, new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.spaces.motion', false)}));
        new Adw.Window({title: 'page', default_width: 640, default_height: 640, content: page}).present();
        new GLib.MainLoop(null, false).run();`, null, false, 0, null);
    const launcher = new Gio.SubprocessLauncher();
    launcher.setenv('WAYLAND_DISPLAY', 'spikes-0', true);
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    const page = launcher.spawnv(['gjs', '-m', file.get_path()]);
    check('the preferences page opens', await until(() => win('page')?.get_compositor_private()?.visible, 15000));
    await sleep(1500);
    Main.activateWindow(win('page'));
    await shot('motion-prefs');
    for (let i = 0; i < 8 && settings.get_boolean('windows'); i++) {
        await press(Clutter.KEY_Tab);
        if (i > 2)
            await press(Clutter.KEY_space);
        await press(Clutter.KEY_Escape);
    }
    check('and works from the keyboard', !settings.get_boolean('windows') || !settings.get_boolean('workspaces') ||
        !settings.get_boolean('popups') || !settings.get_boolean('launch'));
    page.force_exit();
    file.delete(null);
}
