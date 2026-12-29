// Inside the headless Shell: GNOME's own shortcuts and gesture handlers with Spaces on,
// keyboard-only use of the cards, and accessibility settings.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

export async function run({Main, Shell, Gio, GLib, sleep, log, openWindow, windows}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    const extra = (GLib.getenv('EXTRA') ?? '').split(',').filter(Boolean);
    const enable = async id => {
        Main.extensionManager.enableExtension(id);
        for (let i = 0; i < 100 && Main.extensionManager.lookup(id)?.state !== 1; i++)
            await sleep(100);
        check(`${id} active`, Main.extensionManager.lookup(id)?.state === 1,
            Main.extensionManager.lookup(id)?.error ?? 'not found');
    };
    const shot = async name => {
        const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/${name}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Promise(r => new Shell.Screenshot()
            .screenshot(false, stream, (s, res) => (s.screenshot_finish(res), r())));
        stream.close(null);
    };

    for (let i = 0; i < 100 && !Main.extensionManager.lookup(uuid); i++)
        await sleep(100);
    for (const id of extra)
        await enable(id);
    ['a', 'b'].forEach(openWindow);
    for (let i = 0; i < 200 && windows().filter(w => w.get_compositor_private()?.mapped).length < 2; i++)
        await sleep(100);
    await sleep(500);
    await enable(uuid);
    const ext = Main.extensionManager.lookup(uuid).stateObj;
    const strip = Main.overview._overview.controls._thumbnailsBox;
    const win = t => windows().find(w => w.title === t);
    const reset = async () => {
        while (wm.n_workspaces < 3)
            wm.append_new_workspace(false, global.get_current_time());
        while (wm.n_workspaces > 3)
            wm.remove_workspace(wm.get_workspace_by_index(wm.n_workspaces - 1), global.get_current_time());
        ['Code', 'Web', 'Music'].forEach((n, i) => ext._workspaces.rename(wm.get_workspace_by_index(i), n));
        ['a', 'b'].forEach(t => win(t).change_workspace_by_index(0, false));
        wm.get_workspace_by_index(0).activate(global.get_current_time());
        await sleep(600);
    };
    const names = () => Array.from({length: wm.n_workspaces}, (_, i) => ext._workspaces.name(i)).join('|');
    const active = () => wm.get_active_workspace_index();

    const keyboard = Clutter.get_default_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const press = async (...keys) => {
        for (const k of keys)
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
        for (const k of [...keys].reverse())
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
        await sleep(700);
    };
    const {KEY_Super_L: SUPER, KEY_Shift_L: SHIFT, KEY_Control_L: CTRL, KEY_Alt_L: ALT} = Clutter;

    Main.overview.hide();
    await sleep(800);
    await reset();

    // GNOME's shortcuts
    await press(SUPER, Clutter.KEY_Page_Down);
    check('Super+PageDown switches', active() === 1, active());
    await press(SUPER, Clutter.KEY_Page_Up);
    check('Super+PageUp switches back', active() === 0, active());
    await press(CTRL, ALT, Clutter.KEY_Right);
    check('Ctrl+Alt+Right switches', active() === 1, active());
    await press(CTRL, ALT, Clutter.KEY_Left);
    win('a').activate(global.get_current_time());
    await sleep(400);
    await press(SUPER, SHIFT, Clutter.KEY_Page_Down);
    check('Super+Shift+PageDown moves the window', win('a').get_workspace().index() === 1 && active() === 1,
        `${win('a').get_workspace().index()} ${active()}`);
    await press(SUPER);
    check('Super opens the overview', Main.overview.visible);
    await press(SUPER);
    check('Super closes it', !Main.overview.visible);

    // GNOME's gesture handlers, driven as the touchpad tracker would (no real touchpad here)
    await reset();
    const swipe = async (tracker, direction) => {
        tracker.emit('begin', 0);
        const [from, points] = tracker.lastConfirm;
        const next = points[points.indexOf(points.reduce((a, b) =>
            Math.abs(b - from) < Math.abs(a - from) ? b : a)) + direction];
        tracker.emit('update', next);
        tracker.emit('end', 200, next);
        await sleep(900);
    };
    const trackers = [Main.wm._workspaceAnimation._swipeTracker, Main.overview._swipeTracker];
    for (const tracker of trackers) {
        const confirm = tracker.confirmSwipe;
        tracker.confirmSwipe = function (distance, points, progress, cancel) {
            this.lastConfirm = [progress, points];
            confirm.call(this, distance, points, progress, cancel);
        };
    }
    check('swipe trackers enabled', trackers.every(t => t.enabled));
    await swipe(trackers[0], 1);
    check('horizontal swipe switches one workspace', active() === 1, active());
    await swipe(trackers[0], -1);
    check('and back', active() === 0, active());
    await swipe(trackers[1], 1);
    check('upward swipe opens the overview, with cards', Main.overview.visible &&
        ext._shelf._cards.size === 3, ext._shelf._cards.size);
    await swipe(trackers[1], -1);
    check('downward swipe closes it', !Main.overview.visible);

    // keyboard only
    await reset();
    Main.overview.show();
    await sleep(1500);
    const item = Main.ctrlAltTabManager._items.find(i => i.name === 'Workspace cards');
    check('cards are a Ctrl+Alt+Tab group', !!item);
    Main.ctrlAltTabManager.focusGroup(item);
    await sleep(300);
    const focused = () => global.stage.get_key_focus()?.text;
    check('focusing the group lands on the first card', focused() === 'Code', focused());
    await press(Clutter.KEY_Right);
    check('Right moves focus', focused() === 'Web', focused());
    await press(Clutter.KEY_End);
    check('End goes to the last', focused() === 'Music', focused());
    await press(Clutter.KEY_Home);
    check('Home goes to the first', focused() === 'Code', focused());
    check('focused card describes itself',
        global.stage.get_key_focus().accessible_name === 'Code, workspace 1 of 3, active',
        global.stage.get_key_focus().accessible_name);
    await shot('m5-focus');
    await press(CTRL, Clutter.KEY_Right);
    check('Ctrl+Right reorders and keeps focus', names() === 'Web|Code|Music' && focused() === 'Code',
        `${names()} ${focused()}`);
    await press(Clutter.KEY_F2);
    check('F2 renames the focused card', !!ext._indicator._dialog);
    ext._indicator._dialog.contentLayout.get_children()[1].text = 'Mail';
    await press(Clutter.KEY_Return);
    check('rename saved, focus returns to the card', names() === 'Web|Mail|Music' && focused() === 'Mail' &&
        Main.overview.visible, `${names()} ${focused()}`);
    await press(Clutter.KEY_Left);
    await press(Clutter.KEY_Delete);
    check('Delete on an empty card removes it, focus stays on a card', names() === 'Mail|Music' &&
        ['Mail', 'Music'].includes(focused()), `${names()} ${focused()}`);
    await reset();
    Main.overview.show();
    await sleep(800);
    Main.ctrlAltTabManager.focusGroup(item);
    await press(Clutter.KEY_Delete);
    check('Delete on an occupied card asks, focus on Cancel', !!ext._indicator._dialog &&
        global.stage.get_key_focus()?.label === 'Cancel', String(global.stage.get_key_focus()));
    await press(Clutter.KEY_Return);
    check('Enter on Cancel keeps everything', wm.n_workspaces === 3 && !ext._indicator._dialog);
    await press(Clutter.KEY_Right);
    await press(Clutter.KEY_Return);
    check('Enter switches to the focused card', active() === 1, active());
    Main.overview.hide();
    await sleep(600);

    // accessibility settings
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    await reset();
    iface.set_double('text-scaling-factor', 1.5);
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'}).set_boolean('high-contrast', true);
    await sleep(1500);
    Main.overview.show();
    await sleep(1500);
    const clipped = () => strip._thumbnails.some(t => {
        const {caption} = ext._shelf._cards.get(t);
        return caption.height + 1 < caption.get_preferred_height(-1)[1] ||
            caption.get_transformed_position()[1] + caption.height > strip.get_transformed_position()[1] + strip.height + 1;
    });
    check('large text and high contrast: names not clipped', !clipped());
    await shot('m5-large-text-high-contrast');
    Main.overview.hide();
    iface.set_double('text-scaling-factor', 1.0);
    iface.set_boolean('enable-animations', false);
    await sleep(1500);
    check('animations are off', !St.Settings.get().enable_animations);
    Main.overview.show();
    await sleep(800);
    ext._workspaces.create();
    ext._workspaces.move(0, 3);
    ext._workspaces.remove(0);
    await sleep(1200);
    check('animations off: create, reorder, delete all complete', strip._thumbnails.length === 3 &&
        ext._shelf._cards.size === 3 && strip._thumbnails.every(t => t.translation_x === 0 && t.opacity === 255),
        `${strip._thumbnails.length} ${ext._shelf._cards.size}`);
    Main.overview.hide();
    iface.set_boolean('enable-animations', true);

    // Tiling Assistant: what happens to a tiled window
    if (extra.includes('tiling-assistant@ubuntu.com')) {
        await reset();
        const rect = () => {
            const r = win('a').get_frame_rect();
            return `${r.x},${r.y},${r.width}x${r.height}`;
        };
        win('a').activate(global.get_current_time());
        await sleep(400);
        await press(SUPER, Clutter.KEY_Left);
        await sleep(800);
        const tiled = rect();
        check('tiled by its shortcut', win('a').isTiled === true, tiled);
        ext._workspaces.move(0, 2);
        await sleep(800);
        check('reordering keeps the window tiled', win('a').isTiled === true && rect() === tiled, rect());
        win('a').change_workspace_by_index(0, false);
        await sleep(800);
        log(`note: moving a tiled window to another workspace: ${tiled} -> ${rect()}, tiled=${!!win('a').isTiled}`);
    }

    Main.extensionManager.disableExtension(uuid);
    await sleep(800);
    check('disabled: Ctrl+Alt+Tab group removed',
        !Main.ctrlAltTabManager._items.some(i => i.name === 'Workspace cards'));
    for (const id of extra)
        check(`${id} still active`, Main.extensionManager.lookup(id)?.state === 1);
}
