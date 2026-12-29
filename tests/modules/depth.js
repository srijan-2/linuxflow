// Depth: movement, light over the day, a wallpaper per workspace, and that nothing of it stays behind.
// The depth model is played by a script that copies made-up depth data, so this runs on a machine without the model;
// tests/depth.test.js tests the real one. tests/modules/depth-look.js makes the pictures to look at.
// run: SIZE=1920x1080
// run: SIZE=1280x720,1920x1080
// expect: no depth for a wallpaper: the helper stopped
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, mock, pointer, press, shot, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';

const SHARED = 'file:///usr/share/backgrounds/';
const [FUJI, TREE, NUMBAT, CLOUDS] = ['Fuji_san_by_amaral.png', 'Province_of_the_south_of_france_by_orbitelambda.jpg',
    'Little_numbat_boy_by_azskalt.png', 'Clouds_by_Tibor_Mokanszki.jpg'].map(f => SHARED + f);
const CACHE = `${GLib.get_user_cache_dir()}/spaces`;
const TOOLS = `${GLib.get_user_data_dir()}/spaces/depth`;
const read = path => new TextDecoder().decode(GLib.file_get_contents(path)[1]);
const runs = () => GLib.file_test(`${TOOLS}/runs`, GLib.FileTest.EXISTS) ? read(`${TOOLS}/runs`).trim().split('\n').length : 0;

// a stand-in for the Python environment: a hill with a sharp edge against the sky, and a note of every run
function installFakeModel(command = '') {
    GLib.mkdir_with_parents(`${TOOLS}/venv/bin`, 0o700);
    GLib.mkdir_with_parents(`${TOOLS}/made`, 0o700);
    const [w, h] = [960, 540];
    const pixels = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++)
            pixels.fill(y > 200 + 100 * Math.cos(x / 100) ? 230 : 20, (y * w + x) * 3, (y * w + x) * 3 + 3);
    }
    GdkPixbuf.Pixbuf.new_from_bytes(pixels, GdkPixbuf.Colorspace.RGB, false, 8, w, h, w * 3).savev(`${TOOLS}/made/depth.png`, 'png', [], []);
    GLib.file_set_contents(`${TOOLS}/made/meta.json`, JSON.stringify({version: 1, size: [1920, 1080], focal: [0.5, 0.6]}));
    GLib.file_set_contents(`${TOOLS}/model.onnx`, '');
    GLib.file_set_contents(`${TOOLS}/venv/bin/python`, `#!/bin/sh
echo run >> '${TOOLS}/runs'
${command}
while [ $# -gt 0 ]; do case $1 in --cache) cache=$2 ;; --key) key=$2 ;; esac; shift; done
mkdir -p "$cache/links" "$cache/made-$key" && cp '${TOOLS}'/made/* "$cache/made-$key/" && ln -sfn "../made-$key" "$cache/links/$key"
`);
    GLib.chmod(`${TOOLS}/venv/bin/python`, 0o700);
}

const group = () => Main.layoutManager._backgroundGroup;
const desktop = (i = Main.layoutManager.primaryIndex) => group().get_children().find(a => a.content?.monitor === i && a.opacity === 255);

export async function run({openWindow, windows}) {
    Main.overview.hide();
    const gnome = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    ['picture-uri', 'picture-uri-dark'].forEach(k => gnome.set_string(k, FUJI));
    await sleep(1500);
    const theirs = () => gnome.settings_schema.list_keys().map(k => gnome.get_value(k).print(true)).join();
    const before = theirs();
    const createActor = Background.BackgroundManager.prototype._createBackgroundActor;
    const stock = desktop().content.background;
    const primary = Main.layoutManager.primaryIndex;

    // --- without the model ---
    const ext = await spaces('depth');
    const ws = ext._workspaces, manager = global.workspace_manager;
    let depth = ext._modules.get('depth');
    const settings = depth._settings;
    const pictures = () => [...depth._pictures._all.values()];
    const settled = () => until(() => pictures().length && pictures().every(p => p.state !== 'loading') && !depth._idle, 30000);
    const effects = () => [...depth._actors].filter(([a, e]) => a.content.monitor === primary && e.effect).map(([, e]) => e.effect);
    const restart = async () => {
        ext._settings.set_boolean('module-depth', false);
        await sleep(100);
        ext._settings.set_boolean('module-depth', true);
        depth = ext._modules.get('depth');
        await settled();
    };
    check('starts and reads the wallpaper', !!depth && await settled(), ext._modules.errors.get('depth'));
    check('without the model it is simply flat', pictures()[0].state === 'ready' && !pictures()[0].depth && !effects().length);
    check('and GNOME draws its own wallpaper', desktop().content.background === stock);
    settings.set_boolean('pause-on-battery', false);
    settings.set_boolean('drift', true);
    check('the slow camera works without the model', await until(() => effects()[0]?._camera[2] > 1.0001, 5000));
    settings.set_boolean('drift', false);
    check('and comes back to rest', await until(() => (!effects().length || !effects()[0].enabled) && !depth._camera.moving, 10000));

    // --- D1: once per picture ---
    installFakeModel();
    await restart();
    check('with the model depth data is made', await until(() => effects().length === 1, 10000), pictures().map(p => p.depth));
    check('one run for one picture', runs() === 1, runs());
    await restart();
    await until(() => effects().length === 1);
    check('no second run after switching off and on', runs() === 1, runs());

    // --- D2: movement ---
    const m = Main.layoutManager.primaryMonitor;
    const at = async f => {
        await pointer.move(m.x + m.width * f, m.y + m.height / 2, 3);
        await until(() => !depth._camera.moving, 3000);
        return effects()[0]._camera[0];
    };
    const left = await at(0.02), right = await at(0.98);
    check('near things move against the pointer', left > right && Math.abs(left - right) * m.width > 6, `${left} ${right}`);
    check('never further than the setting', Math.max(Math.abs(left), Math.abs(right)) * m.width <= 12.01);
    let frames = 0;
    const counter = global.stage.connect('after-paint', () => frames++);
    await sleep(1500);
    check('nothing is painted while the pointer rests', frames <= 1, frames);
    openWindow('cover');
    await until(() => windows().length === 1);
    windows()[0].maximize(Meta.MaximizeFlags.BOTH);
    if (primary !== windows()[0].get_monitor())
        windows()[0].move_to_monitor(primary);
    check('a maximized window stops it', await until(() => !depth._camera.moving && depth._camera._options.still[primary] && !effects()[0].enabled, 4000));
    await sleep(500);
    frames = 0;
    const single = Main.layoutManager.monitors.length === 1;
    if (single) {
        check('not even listening to the pointer', !depth._following);
        await pointer.move(300, 500, 20);
        await pointer.move(1500, 500, 20);
        const on = frames;
        ext._settings.set_boolean('module-depth', false);
        await sleep(1000);
        frames = 0;
        await pointer.move(300, 500, 20);
        await pointer.move(1500, 500, 20);
        log(`frames while moving the pointer over a maximized window: ${on} with Depth, ${frames} without`);
        check('no frame more than without Depth', on <= frames + 1, `${on} ${frames}`);
        await restart();
    }
    windows()[0].unmaximize(Meta.MaximizeFlags.BOTH);
    check('and it goes on afterwards', await until(() => effects()[0]?.enabled, 6000));
    windows()[0].move_resize_frame(true, m.x, m.y + 40, m.width / 2, m.height - 40);
    await sleep(500);
    depth._syncMotion();
    check('half covered is not covered', !depth._camera._options.still[primary]);
    windows()[0].make_fullscreen();
    check('fullscreen stops it', await until(() => depth._camera._options.still[primary] && !effects()[0]?.enabled, 4000));
    windows()[0].unmake_fullscreen();
    await until(() => effects()[0]?.enabled, 4000);

    settings.set_boolean('pause-on-battery', true); // the mocked laptop is on battery
    check('on battery it stands still', await until(() => !depth._camera.moving && !effects()[0].enabled, 3000));
    mock('/org/freedesktop/UPower', 'org.freedesktop.UPower', 'OnBattery', new GLib.Variant('b', false));
    check('plugged in it moves again', await until(() => effects()[0].enabled, 3000));
    settings.set_boolean('drift', true);
    await sleep(1000);
    iface.set_boolean('enable-animations', false);
    check('animations off: at rest at once', await until(() => !depth._camera.moving && !effects()[0].enabled, 1000));
    iface.set_boolean('enable-animations', true);
    check('drifts again', await until(() => effects()[0].enabled, 3000));
    settings.set_boolean('drift', false);

    // --- D5: a wallpaper per workspace ---
    while (ws.count < 5)
        ws.create();
    manager.get_workspace_by_index(0).activate(global.get_current_time());
    await sleep(600);
    const shows = (actor, uri, phase = 'day') => {
        const {background} = actor.content;
        const [key] = [...depth._backdrops].find(([, b]) => b.background === background) ?? ['stock'];
        return key === uri && (key === 'stock' || JSON.parse(depth._backdrops.get(key)._id)[0][0].includes(phase === 'day' ? '' : phase));
    };
    depth.setWallpaper(ws.id(1), TREE);
    depth.setWallpaper(ws.id(2), NUMBAT);
    depth.setWallpaper(ws.id(3), CLOUDS);
    await settled();
    await until(() => depth._backdrops.get(CLOUDS)?.background, 5000);
    check('the first workspace keeps GNOME’s wallpaper', shows(desktop(), 'stock'));
    const loaded = () => [...depth._backdrops].filter(([, b]) => !JSON.parse(b._id)[0][0].includes('-small')).map(([k]) => k.split('/').at(-1));
    check('only the neighbour is loaded in full', loaded().length === 1 && TREE.endsWith(loaded()[0]), loaded());

    press(Clutter.KEY_Super_L, Clutter.KEY_Page_Down);
    await until(() => Main.wm._workspaceAnimation._switchData, 1000);
    const slides = Main.wm._workspaceAnimation._switchData?.monitors.find(g => g.index === primary)._workspaceGroups ?? [];
    await Promise.resolve();
    check('both workspaces slide with their own wallpaper', slides.length === 2 && shows(slides[0]._bgManager.backgroundActor, 'stock') &&
        shows(slides[1]._bgManager.backgroundActor, TREE), slides.length);
    await until(() => !Main.wm._workspaceAnimation._switchData, 3000);
    check('then the desktop has it', shows(desktop(), TREE));
    if (!single) {
        check('the other monitor does not switch and keeps GNOME’s', shows(desktop(1 - primary), 'stock'));
        const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
        mutter.set_boolean('workspaces-only-on-primary', false);
        for (const [i, uri] of [[0, 'stock'], [1, TREE]]) {
            ws.workspace(i).activate(global.get_current_time());
            await until(() => !Main.wm._workspaceAnimation._switchData, 3000);
            check(`both monitors switch together: ${i}`, await until(() => shows(desktop(primary), uri) && shows(desktop(1 - primary), uri), 3000));
        }
        mutter.reset('workspaces-only-on-primary');
        ws.workspace(0).activate(global.get_current_time());
        await sleep(600);
        ws.workspace(1).activate(global.get_current_time());
        await sleep(600);
    }
    await until(() => loaded().length === 2, 3000);
    check('two neighbours are loaded, far ones small', loaded().length === 2, loaded());

    const viewsNow = () => Main.overview._overview.controls._workspacesDisplay._workspacesViews.find(v => v._workspaces)?._workspaces;
    let firstFrame = null;
    const painted = global.stage.connect('before-paint', () => {
        const active = viewsNow()?.[1];
        if (active)
            firstFrame ??= shows(active._background._bgManager.backgroundActor, TREE);
    });
    Main.overview.show();
    await until(() => !Main.overview.animationInProgress, 3000);
    await sleep(500);
    global.stage.disconnect(painted);
    check('right from the first frame of the overview', firstFrame === true, firstFrame);
    const views = viewsNow();
    const expected = ['stock', TREE, NUMBAT, CLOUDS, 'stock'];
    check('the overview shows each workspace with its own', views.length === 5 &&
        views.every((v, i) => shows(v._background._bgManager.backgroundActor, expected[i])));
    const strip = Main.overview._overview.controls._thumbnailsBox;
    check('and so do the cards', strip._thumbnails.length === 5 && strip._thumbnails.every(t =>
        depth._cards.get(t)?.visible && depth._cards.get(t).get_first_child().content));
    check('at rest in the overview', !depth._camera.moving && !effects().length);
    await shot(`depth-overview-${m.width}`);
    ext._settings.set_boolean('module-depth', false); // in the middle of it all
    await sleep(200);
    check('off while the overview is open: everything GNOME’s again',
        views.every(v => v._background._bgManager.backgroundActor.content.background === stock) &&
        strip._thumbnails.every(t => t._viewport.get_n_children() === 1));
    Main.overview.hide();
    await sleep(600);
    await restart();
    await until(() => shows(desktop(), TREE), 5000);

    // what stands in for the desktop, as in Flow's overview of an app, shows the same
    const standIn = new Clutter.Actor();
    const standInManager = new Background.BackgroundManager({container: standIn, monitorIndex: m.index, vignette: true});
    Main.layoutManager.uiGroup.add_child(standIn);
    await sleep(100);
    check('a copy of the desktop has its wallpaper', shows(standInManager.backgroundActor, TREE));
    standInManager.destroy();
    standIn.destroy();

    const id = ws.id(1);
    ws.move(1, 3);
    await sleep(300);
    check('the wallpaper moves with its workspace', ws.id(3) === id && depth._keyOf(ws.workspace(3)) === TREE && shows(desktop(), TREE));
    ws.move(3, 1);
    ws.remove(4);
    ws.remove(3);
    await sleep(500);
    check('removing a workspace is fine', depth._keyOf(ws.workspace(2)) === NUMBAT);

    const broken = `${GLib.get_home_dir()}/broken picture.png`;
    GLib.file_set_contents(broken, 'not a picture');
    for (const uri of ['file:///no/such/file.jpg', `file://${broken.replace(' ', '%20')}`, 'file:///etc/passwd', 'https://example.org/a.jpg', 'nonsense']) {
        depth.setWallpaper(id, uri);
        await sleep(100);
        await settled();
        check(`falls back to GNOME’s wallpaper: ${uri.slice(0, 24)}`, await until(() => shows(desktop(), 'stock'), 5000));
    }
    depth.setWallpaper(id, null);
    check('null takes it away', !(id in settings.get_value('wallpapers').deepUnpack()));

    // --- D4: light over the day ---
    const clock = hour => {
        const day = GLib.DateTime.new_now_local();
        depth._now = () => GLib.DateTime.new_local(day.get_year(), day.get_month(), day.get_day_of_month(), Math.floor(hour), Math.round(hour % 1 * 60), 0);
    };
    const files = () => JSON.parse(depth._backdrops.get('')?._id ?? '[[]]')[0].map(f => f.split('/').at(-1));
    clock(12);
    settings.set_string('light', 'grade');
    await sleep(100);
    await settled();
    check('by day the picture is GNOME’s own file', await until(() => files().every(f => FUJI.endsWith(f) && f), 8000), files());
    check('one timer until the next change', depth._due > 0 && depth._light.wait === 6 * 3600, depth._light.wait);
    clock(18.5);
    Main.panel.statusArea.dateMenu._clock.notify('clock'); // as the panel's clock does when the time was changed
    check('a changed clock is noticed', await until(() => files().at(-1) === 'dusk.png' && depth._backdrops.get('')._t === 0.5, 5000), files());
    clock(23);
    LoginManager.getLoginManager().emit('prepare-for-sleep', false);
    check('waking up from suspend too', await until(() => files()[0] === 'night.png' && depth._backdrops.get('').background, 5000), files());
    check('the desktop shows it', await until(() => shows(desktop(), '', 'night'), 2000));
    const told = JSON.parse(read(`${CACHE}/depth/current.json`));
    check('the lock screen is told', told.files?.[0].endsWith('night.png') && told.picture === '/usr/share/backgrounds/Fuji_san_by_amaral.png' && !!told.depth);
    settings.set_value('light-pictures', new GLib.Variant('a{ss}', {day: CLOUDS, night: NUMBAT, nonsense: 'x'}));
    settings.set_string('light', 'pictures');
    await sleep(100);
    await settled();
    check('a set of pictures by time', await until(() => shows(desktop(), '') && depth._look('').pictures[0].uri === NUMBAT, 5000));
    settings.set_value('light-pictures', new GLib.Variant('a{ss}', {day: CLOUDS, night: 'file:///gone/night.jpg'}));
    check('a missing one is replaced by the one before', await until(() => shows(desktop(), '') && depth._look('')?.pictures[0].uri === CLOUDS, 5000));
    let syncs = 0;
    depth._sync = function () {
        syncs++;
        Object.getPrototypeOf(this)._sync.call(this);
    };
    await sleep(1000);
    delete depth._sync;
    check('and not tried again and again', syncs < 3, syncs);
    settings.set_string('light', 'off');
    check('off: GNOME’s wallpaper', await until(() => shows(desktop(), 'stock') && !depth._due, 3000));

    // --- other settings of the desktop ---
    gnome.set_enum('picture-options', 1); // tiled
    await sleep(1500);
    check('a tiled wallpaper is left alone', depth._look('') === null && !effects().length);
    gnome.reset('picture-options');
    check('and used again when it fills the screen', await until(() => effects().length === 1, 5000), effects().length);

    // --- off and on ---
    depth.setWallpaper(ws.id(0), TREE);
    await settled();
    settings.set_boolean('drift', true);
    const children = () => [group().get_n_children(), Main.uiGroup.get_n_children(), global.window_group.get_n_children()].join();
    ext._settings.set_boolean('module-depth', false);
    await sleep(1200);
    const clean = children();
    for (let i = 0; i < 20; i++) {
        ext._settings.set_boolean('module-depth', true);
        if (i % 5 === 0)
            press(Clutter.KEY_Super_L, i % 2 ? Clutter.KEY_Page_Down : Clutter.KEY_Page_Up);
        await sleep(i * 20); // sooner and later, also in the middle of loading and of a workspace switch
        ext._settings.set_boolean('module-depth', false);
    }
    await sleep(1500);
    check('20 times on and off leaves no actor', children() === clean, `${clean} ${children()}`);
    check('no effect and GNOME’s background', group().get_children().every(a => !a.get_effects().length && a.content.background === desktop().content.background));
    check('no override', Background.BackgroundManager.prototype._createBackgroundActor === createActor);
    check('nothing for the lock screen', !GLib.file_test(`${CACHE}/depth/current.json`, GLib.FileTest.EXISTS));

    installFakeModel('exec sleep 60');
    GLib.spawn_command_line_sync(`rm -rf '${CACHE}/depth'`);
    const helpers = () => new TextDecoder().decode(GLib.spawn_command_line_sync('pgrep -u ' + new Gio.Credentials().get_unix_user() + ' -f "^sleep 60$"')[1]).trim();
    ext._settings.set_boolean('module-depth', true);
    const count = runs();
    await until(() => runs() > count, 10000);
    ext._settings.set_boolean('module-depth', false);
    check('switching off ends a running helper', await until(() => !helpers(), 3000), helpers());
    installFakeModel('exit 1');
    await restart();
    await until(() => runs() > count + 1, 5000);
    await sleep(500);
    check('a failing helper leaves it flat', depth._pictures && !effects().some(e => e._depth !== depth._flat));

    check('GNOME’s wallpaper settings were never written', theirs() === before, theirs());
    global.stage.disconnect(counter);
    await toggle(SPACES, false);
}
