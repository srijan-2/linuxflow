// Spike 4: check the one-liner in window-ids.js before the user pastes it into Looking Glass.
export async function run({Shell, Gio, GLib, sleep, openWindow}) {
    openWindow('one');
    await sleep(3000);
    const file = GLib.build_filenamev([GLib.path_get_dirname(GLib.getenv('SPIKE')), 'window-ids.js']);
    const [, bytes] = Gio.File.new_for_path(file).load_contents(null);
    new Function('Shell', new TextDecoder().decode(bytes))(Shell);
}
