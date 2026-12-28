// Spike 3: static-workspace switch, delete/reorder/move semantics.
export async function run({Gio, Meta, sleep, log, openWindow, windows}) {
    const wm = global.workspace_manager;
    const now = () => global.get_current_time();
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    const prefs = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
    const num = () => prefs.get_int('num-workspaces');
    const layout = () => JSON.stringify(Array.from({length: wm.n_workspaces}, (_, i) =>
        wm.get_workspace_by_index(i).list_windows().map(w => w.title).sort().join('+')));
    const state = tag => log(tag, layout(), 'num-workspaces', num());
    const win = t => windows().find(w => w.title === t);
    const place = async () => {
        ['a', 'b', 'c'].forEach((t, i) => win(t).change_workspace_by_index(i, true));
        await sleep(800);
    };

    ['a', 'b', 'c'].forEach(openWindow);
    await sleep(3500);

    for (const safe of [false, true]) {
        mutter.set_boolean('dynamic-workspaces', true);
        prefs.set_int('num-workspaces', 2);
        await sleep(500);
        await place();
        state(`dynamic (safe=${safe})`);
        if (safe) {
            prefs.set_int('num-workspaces', wm.n_workspaces);
            await sleep(300);
        }
        mutter.set_boolean('dynamic-workspaces', false);
        await sleep(800);
        state(`static  (safe=${safe})`);
    }

    wm.append_new_workspace(false, now());
    await sleep(500);
    state('after append');
    wm.remove_workspace(wm.get_workspace_by_index(wm.n_workspaces - 1), now());
    await sleep(500);
    state('after remove last');

    prefs.set_strv('workspace-names', ['A', 'B', 'C', 'D']);
    const objs = Array.from({length: wm.n_workspaces}, (_, i) => wm.get_workspace_by_index(i));
    let wsChanged = 0;
    const ids = ['a', 'b', 'c'].map(t => [win(t), win(t).connect('workspace-changed', () => wsChanged++)]);
    wm.reorder_workspace(objs[0], 2);
    await sleep(500);
    state('reorder 0->2');
    log('same JS object after reorder', wm.get_workspace_by_index(2) === objs[0], 'index()', objs[0].index(),
        'window workspace-changed fired', wsChanged, 'names', JSON.stringify(prefs.get_strv('workspace-names')));
    ids.forEach(([w, id]) => w.disconnect(id));

    wm.remove_workspace(wm.get_workspace_by_index(1), now());
    await sleep(500);
    state('remove index 1 (middle)');
    wm.remove_workspace(wm.get_workspace_by_index(0), now());
    await sleep(500);
    state('remove index 0 (first)');
    log('names after removes', JSON.stringify(prefs.get_strv('workspace-names')));

    while (wm.n_workspaces < 3)
        wm.append_new_workspace(false, now());
    const flags = w => `max=${w.get_maximized()} full=${w.is_fullscreen()} min=${w.minimized} rect=${
        [w.get_frame_rect()].map(r => `${r.x},${r.y},${r.width}x${r.height}`)}`;
    win('a').maximize(Meta.MaximizeFlags.BOTH);
    win('b').make_fullscreen();
    win('c').minimize();
    await sleep(1000);
    for (const t of ['a', 'b', 'c']) {
        const before = flags(win(t));
        win(t).change_workspace_by_index(2, false);
        await sleep(600);
        log('move', t, before === flags(win(t)) ? 'preserved' : 'CHANGED', before, '->', flags(win(t)));
    }

    while (wm.n_workspaces < 40)
        wm.append_new_workspace(false, now());
    await sleep(500);
    log('max workspaces reached', wm.n_workspaces, 'num-workspaces', num());
}
