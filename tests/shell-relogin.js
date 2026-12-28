// A second Shell on the same home directory, as after logging in again.
export async function run({Main, Gio, GLib, sleep, log}) {
    const uuid = 'spaces@antimatter-labs';
    Main.extensionManager.enableExtension(uuid);
    for (let i = 0; i < 100 && Main.extensionManager.lookup(uuid).state !== 1; i++)
        await sleep(100);
    const ext = Main.extensionManager.lookup(uuid).stateObj;
    const [, bytes] = Gio.File.new_for_path(`${GLib.getenv('HOME')}/expected.json`).load_contents(null);
    const expected = new TextDecoder().decode(bytes);
    const actual = JSON.stringify(ext._settings.get_value('workspaces').deepUnpack());
    const names = Array.from({length: global.workspace_manager.n_workspaces}, (_, i) => ext._workspaces.name(i));
    log(actual === expected && names.join('|') === 'Web|Chat|Mail' ? 'ok  ' : 'FAIL',
        'count, order, names and ids survive a new login', names.join('|'));
}
