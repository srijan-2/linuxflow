// Inside the isolated headless Shell (spikes/run.sh): enable, 100 disable/enable cycles, restore.
export async function run({Main, Gio, sleep, log, openWindow, windows}) {
    const uuid = 'spaces@antimatter-labs';
    const wm = global.workspace_manager;
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    const prefs = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
    const check = (name, ok) => log(ok ? 'ok  ' : 'FAIL', name);
    const layout = () => JSON.stringify(Array.from({length: wm.n_workspaces}, (_, i) =>
        wm.get_workspace_by_index(i).list_windows().map(w => w.title).sort().join('+')));
    const ext = () => Main.extensionManager.lookup(uuid);
    const toggle = async on => {
        Main.extensionManager[on ? 'enableExtension' : 'disableExtension'](uuid);
        for (let i = 0; i < 200 && (ext().state === 1) !== on; i++)
            await sleep(10);
        return (ext().state === 1) === on;
    };

    ['a', 'b', 'c'].forEach(openWindow);
    for (let i = 0; i < 150 && !['a', 'b', 'c'].every(t => windows().some(w => w.title === t)); i++)
        await sleep(100);
    log('windows', JSON.stringify(windows().map(w => w.title)));
    await sleep(500);
    prefs.set_int('num-workspaces', 2);
    ['a', 'b', 'c'].forEach((t, i) => windows().find(w => w.title === t).change_workspace_by_index(i, true));
    await sleep(800);
    const before = layout();

    check('enables', await toggle(true));
    await sleep(800);
    check(`take over keeps every window in place ${layout()}`,
        !mutter.get_boolean('dynamic-workspaces') && layout() === before);

    const snapshot = ext().stateObj._settings.get_string('snapshot');
    let good = 0;
    for (let i = 0; i < 100; i++) {
        const off = await toggle(false);
        const stayed = !mutter.get_boolean('dynamic-workspaces') && layout() === before;
        const on = await toggle(true);
        good += off && stayed && on && ext().stateObj._settings.get_string('snapshot') === snapshot;
    }
    check(`100 disable/enable cycles (${good} clean, ${ext().errors?.length ?? 0} errors)`,
        good === 100 && !ext().error);

    const settings = ext().stateObj._settings;
    settings.set_boolean('manage-workspaces', false);
    await sleep(1000);
    check(`switch off restores GNOME settings ${layout()}`,
        mutter.get_boolean('dynamic-workspaces') && prefs.get_int('num-workspaces') === 2 &&
        JSON.parse(layout()).join('') === 'abc');
    settings.set_boolean('manage-workspaces', true);
    await sleep(1000);
    check('switch on takes over again', !mutter.get_boolean('dynamic-workspaces') && JSON.parse(layout()).join('') === 'abc');
}
