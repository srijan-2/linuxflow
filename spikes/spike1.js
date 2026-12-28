// Spike 1: is the nested shell real and isolated?
export async function run({Gio, sleep, log, openWindow, windows}) {
    const s = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
    s.set_strv('workspace-names', ['CANARY']);
    Gio.Settings.sync();
    log('inner names', JSON.stringify(s.get_strv('workspace-names')));
    openWindow('one');
    await sleep(3000);
    log('windows', JSON.stringify(windows().map(w => [w.get_title(), w.get_wm_class()])));
}
