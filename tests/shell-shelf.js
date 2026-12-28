// Inside the headless Shell: the card shelf, at whatever SIZE the monitor is.
// EXTRA lists other extensions to run alongside.
import Clutter from 'gi://Clutter';

export async function run({Main, Shell, Meta, Gio, GLib, sleep, log, openWindow, windows}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const size = `${global.stage.width}x${global.stage.height}`;
    const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', `[${size}] ${name}`, ok ? '' : got);
    const shot = async name => {
        const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/${name}-${size}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Promise(r => new Shell.Screenshot()
            .screenshot(false, stream, (s, res) => (s.screenshot_finish(res), r())));
        stream.close(null);
    };
    const enable = async id => {
        Main.extensionManager.enableExtension(id);
        for (let i = 0; i < 100 && Main.extensionManager.lookup(id)?.state !== 1; i++)
            await sleep(100);
        check(`${id} enabled`, Main.extensionManager.lookup(id)?.state === 1,
            Main.extensionManager.lookup(id)?.error);
    };
    const extra = (GLib.getenv('EXTRA') ?? '').split(',').filter(Boolean);

    for (let i = 0; i < 100 && !Main.extensionManager.lookup(uuid); i++)
        await sleep(100);
    for (const id of extra)
        await enable(id);
    ['a', 'b', 'c', 'd', 'e', 'f'].forEach(openWindow);
    for (let i = 0; i < 200 && windows().length < 6; i++)
        await sleep(100);
    await sleep(500);
    const win = t => windows().find(w => w.title === t);
    await enable(uuid);
    const ext = Main.extensionManager.lookup(uuid).stateObj;

    const count = async n => {
        while (wm.n_workspaces < n)
            wm.append_new_workspace(false, global.get_current_time());
        while (wm.n_workspaces > n)
            wm.remove_workspace(wm.get_workspace_by_index(wm.n_workspaces - 1), global.get_current_time());
        await sleep(1200);
    };
    const strip = Main.overview._overview.controls._thumbnailsBox;
    const card = i => ext._shelf._cards.get(strip._thumbnails[i]);
    const bounds = actor => {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return {x, y, right: x + w, bottom: y + h, w, h};
    };

    await count(3);
    ['Code', 'Web', 'A very long workspace name that cannot possibly fit under one card']
        .forEach((n, i) => ext._workspaces.rename(wm.get_workspace_by_index(i), n));
    ['b', 'c', 'd', 'e', 'f'].forEach(t => win(t).change_workspace_by_index(1, false));
    win('a').change_workspace_by_index(0, false);
    wm.get_workspace_by_index(0).activate(global.get_current_time());
    win('b').minimize();
    await sleep(800);
    Main.overview.show();
    await sleep(1500);

    const captions = () => strip._thumbnails.map((_, i) => card(i).caption.text);
    const marked = () => strip._thumbnails.map((_, i) => (card(i).bar.opacity ? 1 : 0)).join('');
    const icons = i => (card(i).badge.visible ? card(i).badge.get_n_children() : 0);
    check('a caption per card', captions()[0] === 'Code' && captions()[1] === 'Web', captions());
    check('one active marker', marked() === '100', marked());
    check('minimized badge only where a window is minimized', `${icons(0)}${icons(1)}${icons(2)}` === '010',
        `${icons(0)}${icons(1)}${icons(2)}`);
    check('accessible name', strip._thumbnails[1].accessible_name === 'Web, workspace 2 of 3, 1 minimized',
        strip._thumbnails[1].accessible_name);

    for (const t of ['c', 'd', 'e'])
        win(t).minimize();
    await sleep(800);
    check('badge follows while open, then counts past three', icons(1) === 4, icons(1));
    win('b').unminimize();
    await sleep(800);
    check('badge shrinks on restore', icons(1) === 3, icons(1));
    wm.get_workspace_by_index(0).activate(global.get_current_time());
    await sleep(800);

    ext._workspaces.rename(wm.get_workspace_by_index(0), 'Mail');
    ext._workspaces.move(0, 2);
    await sleep(1000);
    check('captions and marker follow rename and reorder', captions()[2] === 'Mail' && marked() === '001',
        `${captions()} ${marked()}`);
    ext._workspaces.move(2, 0);
    await sleep(800);
    await shot('m3-shelf');

    const fits = () => {
        const all = strip._thumbnails.flatMap((t, i) => [bounds(t), bounds(card(i).caption)]);
        return all.every(b => b.x >= 0 && b.right <= global.stage.width && b.w > 0 && b.h > 0);
    };
    for (const n of [1, 4, 10]) {
        await count(n);
        const c = bounds(strip._thumbnails[0]);
        log(`[${size}] ${n} workspaces: card ${Math.round(c.w)}x${Math.round(c.h)}`);
        check(`${n} workspaces: one card each, all on screen`, ext._shelf._cards.size === n && fits(),
            ext._shelf._cards.size);
        check(`${n} workspaces: names below cards`,
            bounds(card(0).caption).y >= c.bottom - 1 && bounds(card(0).caption).bottom <= bounds(strip).bottom + 1);
    }
    await shot('m3-ten');

    // real pointer clicks, on a card and then on a name
    const pointer = Clutter.get_default_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const click = async actor => {
        const b = bounds(actor);
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), b.x + b.w / 2, b.y + b.h / 2);
        await sleep(200);
        for (const state of [Clutter.ButtonState.PRESSED, Clutter.ButtonState.RELEASED])
            pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, state);
        await sleep(1200);
    };
    await count(3);
    await click(strip._thumbnails[2]);
    check('clicking a card switches', wm.get_active_workspace_index() === 2, wm.get_active_workspace_index());
    Main.overview.show();
    await sleep(1500);
    await click(card(1).caption);
    check('clicking a name switches', wm.get_active_workspace_index() === 1, wm.get_active_workspace_index());

    Main.overview.show();
    await sleep(1500);
    Main.extensionManager.disableExtension(uuid);
    await sleep(1200);
    const native = bounds(strip._thumbnails[0]);
    check('disable returns the stock strip', !strip.get_children().some(c => c.style_class?.startsWith('spaces-')) &&
        !Object.hasOwn(strip, 'maxThumbnailScale') && native.w < global.stage.width * 0.06, native.w);
    await enable(uuid);
    await sleep(1200);
    check('enable while the overview is open decorates it',
        Main.extensionManager.lookup(uuid).stateObj._shelf._cards.size === strip._thumbnails.length);
    Main.overview.hide();
    await sleep(800);
}
