// Inside the headless Shell: real pointer drags of windows and cards, and the card animations.
import Clutter from 'gi://Clutter';

export async function run({Main, Shell, Gio, GLib, sleep, log, openWindow, windows}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const size = `${global.stage.width}x${global.stage.height}`;
    const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', `[${size}] ${name}`, ok ? '' : got);
    const enable = async id => {
        Main.extensionManager.enableExtension(id);
        for (let i = 0; i < 100 && Main.extensionManager.lookup(id)?.state !== 1; i++)
            await sleep(100);
    };
    const shot = async name => {
        const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/${name}-${size}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Promise(r => new Shell.Screenshot()
            .screenshot(false, stream, (s, res) => (s.screenshot_finish(res), r())));
        stream.close(null);
    };

    for (let i = 0; i < 100 && !Main.extensionManager.lookup(uuid); i++)
        await sleep(100);
    for (const id of (GLib.getenv('EXTRA') ?? '').split(',').filter(Boolean))
        await enable(id);
    ['a', 'b'].forEach(openWindow);
    for (let i = 0; i < 200 && windows().length < 2; i++)
        await sleep(100);
    await sleep(500);
    await enable(uuid);
    const ext = Main.extensionManager.lookup(uuid).stateObj;
    const shelf = ext._shelf;
    const strip = Main.overview._overview.controls._thumbnailsBox;
    const win = t => windows().find(w => w.title === t);

    while (wm.n_workspaces < 3)
        wm.append_new_workspace(false, global.get_current_time());
    while (wm.n_workspaces > 3)
        wm.remove_workspace(wm.get_workspace_by_index(wm.n_workspaces - 1), global.get_current_time());
    ['Code', 'Web', 'Music'].forEach((n, i) => ext._workspaces.rename(wm.get_workspace_by_index(i), n));
    ['a', 'b'].forEach(t => win(t).change_workspace_by_index(0, false));
    wm.get_workspace_by_index(0).activate(global.get_current_time());
    await sleep(500);
    Main.overview.show();
    await sleep(1500);

    const card = i => shelf._cards.get(strip._thumbnails[i]);
    const captions = () => strip._thumbnails.map((_, i) => card(i).caption.text).join('|');
    const lit = () => strip._thumbnails.map((_, i) => (card(i).drop.opacity ? 1 : 0)).join('');
    const where = () => `${win('a').get_workspace().index()}${win('b').get_workspace().index()}`;
    const names = () => Array.from({length: wm.n_workspaces}, (_, i) => ext._workspaces.name(i)).join('|');
    const centre = actor => {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return [x + w / 2, y + h / 2];
    };

    const seat = Clutter.get_default_backend().get_default_seat();
    const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    let at = [0, 0];
    const moveTo = async ([x, y]) => {
        const [fx, fy] = at;
        for (let i = 1; i <= 8; i++) {
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), fx + (x - fx) * i / 8, fy + (y - fy) * i / 8);
            await sleep(30);
        }
        at = [x, y];
        await sleep(250);
    };
    const button = async pressed => {
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY,
            pressed ? Clutter.ButtonState.PRESSED : Clutter.ButtonState.RELEASED);
        await sleep(100);
    };
    const escape = async () => {
        for (const state of [Clutter.KeyState.PRESSED, Clutter.KeyState.RELEASED])
            keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Escape, state);
        await sleep(800);
    };
    const grabWindow = async title => {
        const clone = Main.overview._overview.controls._workspacesDisplay._workspacesViews[0]
            ._workspaces[0]._windows.find(w => w.metaWindow.title === title);
        await moveTo(centre(clone));
        await button(true);
    };
    const emptySpace = () => [global.stage.width - 40, global.stage.height / 2];

    // windows
    await grabWindow('a');
    await moveTo(centre(strip._thumbnails[1]));
    check('window over a card: highlighted, says where', lit() === '010' && captions() === 'Code|Move to Web|Music',
        `${lit()} ${captions()}`);
    await shot('m4-window-drag');
    await moveTo(centre(strip._thumbnails[0]));
    check('its own card is not a target', lit() === '000' && captions() === 'Code|Web|Music', `${lit()} ${captions()}`);
    await moveTo(centre(strip._thumbnails[2]));
    await moveTo(emptySpace());
    check('highlight clears on leaving', lit() === '000' && captions() === 'Code|Web|Music', `${lit()} ${captions()}`);
    await moveTo(centre(strip._thumbnails[2]));
    await escape();
    await button(false);
    await sleep(500);
    check('Escape cancels: window stays', where() === '00' && lit() === '000' && Main.overview.visible,
        `${where()} ${lit()}`);
    await grabWindow('a');
    await moveTo(centre(strip._thumbnails[1]));
    await button(false);
    await sleep(1000);
    check('drop moves the window', where() === '10' && lit() === '000' && captions() === 'Code|Web|Music',
        `${where()} ${captions()}`);

    // The headless Shell does not run animations in real time, so record the values they pass through
    // rather than sampling on a clock.
    const slides = new Map();
    for (const thumbnail of strip._thumbnails) {
        thumbnail.connect('notify::translation-x', () => {
            const duration = thumbnail.get_transition('translation-x')?.duration;
            const seen = slides.get(thumbnail) ?? {far: 0, duration: 0};
            slides.set(thumbnail, {far: Math.max(seen.far, Math.abs(thumbnail.translation_x)), duration: duration ?? seen.duration});
        });
    }
    const slid = () => [...slides.values()].filter(v => v.far > 50 && v.duration === 200).length;
    const settled = () => strip._thumbnails.every(t => t.translation_x === 0);

    // cards
    const dragCard = async (from, target) => {
        await moveTo(centre(card(from).caption));
        await button(true);
        await moveTo(target);
    };
    await dragCard(0, centre(strip._thumbnails[2]));
    check('card over a card: highlighted', lit() === '001' && captions() === 'Code|Web|Move here',
        `${lit()} ${captions()}`);
    await shot('m4-card-drag');
    await button(false);
    await sleep(800);
    check('dropping a card reorders names and windows together', names() === 'Web|Music|Code' && where() === '02',
        `${names()} ${where()}`);
    check('every moved card slides from its old place', slid() === 3 && settled(), `${slid()} ${settled()}`);
    check('names followed', captions() === 'Web|Music|Code' && card(0).caption.translation_x === 0, captions());

    const active = wm.get_active_workspace_index();
    const other = (active + 1) % 3;
    await dragCard(other, emptySpace());
    await moveTo(centre(card(other).caption));
    await button(false);
    await sleep(1000);
    check('dragging a name and returning is not a click',
        wm.get_active_workspace_index() === active && Main.overview.visible, wm.get_active_workspace_index());

    await dragCard(2, emptySpace());
    await button(false);
    await sleep(1000);
    check('dropping a card elsewhere changes nothing', names() === 'Web|Music|Code' && lit() === '000', names());
    await dragCard(2, centre(strip._thumbnails[0]));
    await escape();
    await button(false);
    await sleep(500);
    check('Escape cancels a card drag', names() === 'Web|Music|Code' && lit() === '000' && Main.overview.visible,
        names());

    // a second move while the first is still sliding
    slides.clear();
    ext._workspaces.move(0, 2);
    await sleep(20);
    ext._workspaces.move(0, 2);
    await sleep(800);
    check('two quick reorders settle correctly', slid() === 3 && settled() && captions() === names(), captions());

    // create and delete: the name must travel with GNOME's thumbnail animation
    ext._workspaces.create();
    await sleep(30);
    const born = strip._thumbnails.at(-1);
    const hidden = shelf._cards.get(born)?.caption.opacity;
    await sleep(1500);
    check('new card fades in with its name', hidden < 255 && shelf._cards.get(born).caption.opacity === 255, hidden);
    Main.overview.show();
    await sleep(500);
    ext._workspaces.remove(3);
    const dying = strip._thumbnails.at(-1);
    const fading = shelf._cards.get(dying).caption;
    let lowest = 255, together = true;
    for (let i = 0; i < 60 && shelf._cards.has(dying); i++) {
        lowest = Math.min(lowest, fading.opacity);
        together &&= fading.opacity === dying.opacity;
        await sleep(20);
    }
    await sleep(500);
    check('deleted card fades out with its name', lowest < 255 && together && shelf._cards.size === 3,
        `${lowest} ${together} ${shelf._cards.size}`);

    // interrupted by disable and by closing the overview
    await dragCard(0, centre(strip._thumbnails[1]));
    Main.overview.hide();
    await sleep(800);
    await button(false);
    await sleep(500);
    Main.overview.show();
    await sleep(1500);
    const ghosts = () => Main.uiGroup.get_children()
        .filter(c => c instanceof Clutter.Clone && c.source?.style_class === 'workspace-thumbnail').length;
    check('overview closed mid-drag: clean', lit() === '000' && !shelf._monitor && !ghosts(), `${lit()} ${ghosts()}`);
    await dragCard(0, centre(strip._thumbnails[1]));
    Main.extensionManager.disableExtension(uuid);
    await sleep(800);
    await button(false);
    await sleep(800);
    check('disabled mid-drag: nothing left behind',
        !strip.get_children().some(c => c.style_class?.startsWith('spaces-')) && !ghosts(), ghosts());
    await enable(uuid);
    await sleep(1000);
    Main.overview.hide();
    await sleep(800);
}
