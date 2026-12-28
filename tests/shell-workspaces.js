// Inside the headless Shell: every workspace action, through the menu, dialogs and a virtual keyboard.
import Clutter from 'gi://Clutter';

export async function run({Main, Shell, Gio, GLib, sleep, log, openWindow, windows}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const prefs = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
    const check = (name, ok, got = '') => log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    const ws = i => wm.get_workspace_by_index(i);
    const layout = () => Array.from({length: wm.n_workspaces}, (_, i) =>
        ws(i).list_windows().map(w => w.title).sort().join('+')).join('|');
    const names = () => prefs.get_strv('workspace-names').join('|');
    const activate = async i => {
        ws(i).activate(global.get_current_time());
        await sleep(400);
    };

    for (let i = 0; i < 150 && Main.extensionManager.lookup(uuid) === undefined; i++)
        await sleep(100);
    ['a', 'b'].forEach(openWindow);
    for (let i = 0; i < 150 && !['a', 'b'].every(t => windows().some(w => w.title === t)); i++)
        await sleep(100);
    await sleep(500);
    Main.overview.hide();
    const win = t => windows().find(w => w.title === t);
    win('a').change_workspace_by_index(0, true);
    win('b').change_workspace_by_index(1, true);
    await sleep(800);

    Main.extensionManager.enableExtension(uuid);
    for (let i = 0; i < 100 && Main.extensionManager.lookup(uuid).state !== 1; i++)
        await sleep(100);
    const ext = Main.extensionManager.lookup(uuid).stateObj;
    const settings = ext._settings;
    const indicator = Main.panel.statusArea[uuid];
    const ids = () => settings.get_value('workspaces').deepUnpack().map(([id]) => id);
    const item = label => {
        indicator.menu.open(false);
        return indicator.menu._getMenuItems().find(m => m.label?.text === label);
    };
    const choose = async label => {
        const m = item(label);
        m.activate(Clutter.get_current_event());
        await sleep(600);
    };
    const seat = Clutter.get_default_backend().get_default_seat();
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const press = async (...keys) => {
        for (const k of keys)
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
        for (const k of keys.reverse())
            keyboard.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
        await sleep(600);
    };
    const shot = async name => {
        const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/${name}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Promise(r => new Shell.Screenshot()
            .screenshot(false, stream, (s, res) => (s.screenshot_finish(res), r())));
        stream.close(null);
    };

    // start from a known count
    while (wm.n_workspaces > 2)
        wm.remove_workspace(ws(wm.n_workspaces - 1), global.get_current_time());
    await sleep(500);

    await activate(0);
    await choose('Rename…');
    check('rename dialog opens', !!indicator._dialog);
    indicator._dialog.contentLayout.get_children()[1].text = 'Code';
    await press(Clutter.KEY_Return);
    check('Enter saves the name', names() === 'Code|' && !indicator._dialog, names());
    await choose('Rename…');
    indicator._dialog.contentLayout.get_children()[1].text = 'nope';
    await press(Clutter.KEY_Escape);
    check('Escape cancels', names() === 'Code|' && !indicator._dialog, names());
    await activate(1);
    await choose('Rename…');
    await press(Clutter.KEY_Return);
    check('saving the placeholder keeps it unnamed', names() === 'Code|', names());
    ext._workspaces.rename(ws(1), 'Web');

    const codeId = ids()[0];
    await choose('New workspace');
    check('create appends and switches to it', wm.n_workspaces === 3 && wm.get_active_workspace_index() === 2);
    ext._workspaces.rename(ws(2), 'Music');
    check('empty workspace persists', layout() === 'a|b|', layout());

    await activate(0);
    await choose('Move right');
    check('reorder moves windows, name and id together',
        layout() === 'b|a|' && names() === 'Web|Code|Music' && ids()[1] === codeId, `${layout()} ${names()}`);
    check('the moved workspace stays active', wm.get_active_workspace_index() === 1);
    check('left is greyed out on the first', (await activate(0), !item('Move left').sensitive));
    indicator.menu.close(false);

    await activate(1);
    item('New workspace');
    await shot('m2-menu');
    indicator.menu.close(false);
    await choose('Delete');
    check('occupied: asks first', !!indicator._dialog && wm.n_workspaces === 3);
    await shot('m2-delete');
    await press(Clutter.KEY_Escape);
    check('cancel deletes nothing', wm.n_workspaces === 3 && layout() === 'b|a|');
    await choose('Delete');
    indicator._dialog.buttonLayout.get_children()[1].emit('clicked', 1);
    await sleep(800);
    check('confirm moves the window to the previous one, none closed',
        layout() === 'a+b|' && names() === 'Web|Music' && windows().length === 2, `${layout()} ${names()}`);

    await activate(1);
    await choose('Delete');
    check('empty: deleted without asking', wm.n_workspaces === 1 && !indicator._dialog);
    check('last workspace cannot be deleted', !item('Delete').sensitive);
    indicator.menu.close(false);

    // shortcuts
    settings.set_strv('new-workspace', ['<Super><Control>n']);
    settings.set_strv('reorder-workspace-left', ['<Super><Control>j']);
    await sleep(500);
    await press(Clutter.KEY_Super_L, Clutter.KEY_Control_L, Clutter.KEY_n);
    check('shortcut creates', wm.n_workspaces === 2, wm.n_workspaces);
    ext._workspaces.rename(ws(1), 'Mail');
    await press(Clutter.KEY_Super_L, Clutter.KEY_Control_L, Clutter.KEY_j);
    check('shortcut reorders', names() === 'Mail|Web', names());

    // changes made by something other than Spaces
    wm.append_new_workspace(false, global.get_current_time());
    wm.reorder_workspace(ws(0), 2);
    await sleep(500);
    check('outside reorder and append followed', names() === 'Web||Mail', names());
    prefs.set_strv('workspace-names', ['Web', 'Chat', 'Mail']);
    await sleep(300);
    check('outside rename adopted', ext._workspaces.name(1) === 'Chat');

    // a one-window app is pulled to the current workspace
    await activate(0);
    win('a').change_workspace_by_index(1, false);
    await sleep(300);
    Shell.WindowTracker.get_default().get_window_app(win('a')).open_new_window(-1);
    await sleep(600);
    check('one-window app comes here', win('a').get_workspace().index() === 0 &&
        wm.get_active_workspace_index() === 0, win('a').get_workspace().index());

    Main.extensionManager.disableExtension(uuid);
    await sleep(800);
    check('disabled: indicator gone', !Main.panel.statusArea[uuid]);
    Main.extensionManager.enableExtension(uuid);
    await sleep(1000);
    check('names survive disable and enable', names() === 'Web|Chat|Mail' && Main.panel.statusArea[uuid]);

    const again = Main.extensionManager.lookup(uuid).stateObj;
    Gio.File.new_for_path(`${GLib.getenv('HOME')}/expected.json`).replace_contents(
        JSON.stringify(again._settings.get_value('workspaces').deepUnpack()),
        null, false, Gio.FileCreateFlags.NONE, null);
    Gio.Settings.sync();
}
