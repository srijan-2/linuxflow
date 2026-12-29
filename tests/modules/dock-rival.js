// Never two docks: Spaces Dock waits for another one, and undoes what the user asked it to switch off.
// run: EXTRA=ubuntu-dock@ubuntu.com KILL=300
// run: EXTRA=dash-to-panel@jderose9.github.com KILL=300
import Gio from 'gi://Gio';
import {uninstallExtension} from 'resource:///org/gnome/shell/ui/extensionDownloader.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, pointer, shot, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';
import {find, install, pin} from './dock/apps.js';

export async function run() {
    const [rival] = env('EXTRA');
    await install(['Files', 'Web']);
    pin(['Files', 'Web']);
    await toggle(rival);
    const lists = () => JSON.stringify(['enabled-extensions', 'disabled-extensions'].map(key => global.settings.get_strv(key).filter(i => i !== SPACES)));
    const before = lists();
    const dynamic = new Gio.Settings({schema_id: 'org.gnome.mutter'}).get_boolean('dynamic-workspaces');
    const ext = await spaces('dock');
    const settings = ext.getSettings('org.gnome.shell.extensions.spaces.dock');
    const dock = () => ext._modules.get('dock');
    const running = () => Main.extensionManager.lookup(rival).state === 1;
    const notes = () => Main.messageTray.getSources().filter(s => s.title === 'Spaces').flatMap(s => s.notifications);
    Main.overview.hide();
    await sleep(500);

    check('the other dock is on: ours waits', dock() && !dock()._bar && settings.get_strv('waiting-for').join() === rival);
    check('and says so once', notes().length === 1 && notes()[0].title.startsWith('Spaces Dock waits'), notes().length);
    await sleep(800);
    await shot(`dock-rival-note-${rival.split('@')[0]}`);
    notes()[0]?.destroy();
    ext._modules._stop('dock'); // the screen lock, or the next login
    ext._modules._sync('dock');
    await sleep(300);
    check('not again after a lock', !notes().length && !dock()._bar);
    check('nothing was changed by itself', lists() === before && running());

    // it goes and comes by other hands
    await toggle(rival, false);
    check('the other goes: ours comes', await until(() => !!dock()?._bar));
    await toggle(rival);
    check('the other comes: ours goes', await until(() => dock() && !dock()._bar));
    check('that is news again', await until(() => notes().length === 1));

    // the button in the message
    const record = () => JSON.stringify(settings.get_value('switched-off').recursiveUnpack());
    notes()[0].actions[0].activate();
    check('the button switches the other off', await until(() => !running() && !!dock()?._bar), Main.extensionManager.lookup(rival).state);
    check('and writes down what it did', record() === `{"${rival}":true}`, record());
    ext._modules._stop('dock');
    ext._modules._sync('dock');
    await sleep(500);
    check('a lock does not bring it back', !running() && !!dock()._bar && record() !== '{}');
    ext._settings.set_boolean('module-dock', false);
    check('turning ours off does', await until(running) && lists() === before && record() === '{}', `${lists()} ${before}`);

    // the button in preferences
    ext._settings.set_boolean('module-dock', true);
    await until(() => settings.get_strv('waiting-for').length);
    await sleep(500);
    const client = Gio.File.new_for_uri(import.meta.url).resolve_relative_path('../dock/prefs-client.js').get_path();
    Gio.Subprocess.new(['env', 'WAYLAND_DISPLAY=spikes-0', 'GDK_BACKEND=wayland', 'gjs', '-m', client, ext.path], Gio.SubprocessFlags.NONE);
    check('the page of the preferences opens', await until(() => find('page Dock')?.get_frame_rect().width > 0, 20000));
    await sleep(1000);
    const click = async (x, y) => {
        const r = find('page Dock').get_frame_rect();
        await pointer.click(r.x + x, r.y + y);
        await sleep(600);
    };
    await click(200, 22); // a new virtual mouse's first press never reaches a client
    await shot('dock-prefs-waiting');
    await click(538, 100); // the button, as seen in that picture
    check('the button in preferences switches it off, ours is there', await until(() => !running() && !!dock()?._bar));
    await pointer.move(5, 300);
    await sleep(500);
    await shot('dock-prefs');
    find('page Dock').delete(global.get_current_time());
    const {switchOff} = await import(Main.extensionManager.lookup(SPACES).dir.get_child('modules/dock/rivals.js').get_uri());

    // Spaces as a whole
    await toggle(SPACES, false);
    check('turning Spaces off gives it back, too', await until(running) && lists() === before && record() === '{}', lists());
    await toggle(SPACES);
    await until(() => dock());
    await sleep(500);
    switchOff(settings, [rival]);
    await until(() => !!dock()?._bar);
    await toggle(rival);
    check('turned on by hand: ours goes and there is nothing left to undo', await until(() => !dock()?._bar && record() === '{}'), record());
    ext._settings.set_boolean('module-dock', false);
    await sleep(500);
    check('and it stays on', running());

    // removed in GNOME's Extensions app: nothing of ours runs after this
    ext._settings.set_boolean('module-dock', true);
    await until(() => settings.get_strv('waiting-for').length);
    switchOff(settings, [rival]);
    await until(() => !!dock()?._bar);
    const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
    check('Spaces has the workspaces static', !mutter.get_boolean('dynamic-workspaces') && dynamic);
    uninstallExtension(SPACES);
    check('removing Spaces through GNOME brings the other dock back', await until(running) && lists() === before, lists());
    check('and GNOME’s workspace setting', await until(() => mutter.get_boolean('dynamic-workspaces')));
}
