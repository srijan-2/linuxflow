// SPDX-License-Identifier: GPL-2.0-or-later
// Flow: fullscreen windows get a workspace of their own (A17).
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, film, log, press, shot, sleep, until} from '../harness/lib.js';
import {active, at, Client, find, go, KEY, leftovers, names, setup, wm} from './flow/client.js';

export async function run() {
    const {ext, settings} = await setup();
    const part = () => ext._modules.get('flow')._parts.get('fullscreen-workspaces');
    const where = title => find(title)?.get_workspace().index();
    const now = () => global.get_current_time();
    const stored = () => settings.get_value('temporary-workspaces').n_children();
    const ALL = 'Code|Web|Music|Mail';
    const back = async () => {
        await until(() => wm.n_workspaces === 4, 3000);
        await sleep(700);
    };

    const one = await new Client('One').start(), other = await new Client('Other').start();
    await go(1);
    await one.open('film');
    await other.open('neighbour');
    find('film').activate(now());
    one.tell('fullscreen', 'film');
    await sleep(1500);
    check('off by default', names(ext) === ALL && where('film') === 1, names(ext));
    one.tell('unfullscreen', 'film');
    await sleep(800);
    settings.set_boolean('fullscreen-workspaces', true);

    one.tell('fullscreen', 'film');
    await until(() => active() === 2, 5000);
    check('its own workspace, next to the old one, with the app’s name', names(ext) === 'Code|Web|One|Music|Mail', names(ext));
    check('the window is there, fullscreen, and you too', where('film') === 2 && active() === 2 && find('film').is_fullscreen() &&
        global.display.focus_window === find('film'), `${where('film')} ${active()}`);
    check('nothing else moved', where('neighbour') === 1);
    check('it is written down', stored() === 1);
    const session = ext._session;
    const {id} = session.save(null, 'With a film');
    const saved = session._store.load(id);
    check('a profile saved now leaves the temporary workspace out', saved.workspaces.map(w => w.name).join('|') === ALL &&
        saved.windows.find(w => w.title === 'film').workspace === 1, JSON.stringify(saved.workspaces));
    session.restore(id);
    await until(() => !session.running);
    await sleep(1000);
    check('restoring it now changes nothing', names(ext) === 'Code|Web|One|Music|Mail' && where('film') === 2 &&
        session.entries.every(e => e.status === 'exact'), `${names(ext)} ${JSON.stringify(session.entries)}`);
    await film('flow-fullscreen-back', async () => one.tell('unfullscreen', 'film'), {slow: 60, ms: 100});
    await back();
    check('leaving fullscreen brings it home and removes the workspace', names(ext) === ALL && where('film') === 1 && active() === 1 &&
        stored() === 0, `${names(ext)} ${where('film')} ${active()}`);

    // toggled quickly
    let made = 0;
    wm.connectObject('workspace-added', () => made++, one);
    for (let i = 0; i < 4; i++) {
        one.tell(i % 2 ? 'unfullscreen' : 'fullscreen', 'film');
        await sleep(150);
    }
    await sleep(1200);
    check('a quick back and forth does nothing', made === 0 && names(ext) === ALL, made);
    wm.disconnectObject(one);

    // closing, also from GNOME's overview
    one.tell('fullscreen', 'film');
    await until(() => wm.n_workspaces === 5);
    await sleep(800);
    one.tell('close', 'film');
    await back();
    check('closing it removes the workspace and goes home', names(ext) === ALL && active() === 1, `${names(ext)} ${active()}`);
    await one.open('film');
    one.tell('fullscreen', 'film');
    await until(() => wm.n_workspaces === 5);
    await sleep(800);
    Main.overview.show();
    await sleep(1000);
    find('film').delete(now());
    await back();
    check('closed in the overview too', names(ext) === ALL && active() === 1 && Main.overview.visible, `${names(ext)} ${active()}`);
    Main.overview.hide();
    await sleep(800);

    // fullscreen from the start, several at once
    one.tell('full', 'game');
    await one.shown('game');
    await until(() => wm.n_workspaces === 5);
    await sleep(700);
    check('an app that starts fullscreen', names(ext) === 'Code|Web|One|Music|Mail' && where('game') === 2 && active() === 2,
        `${names(ext)} ${where('game')}`);
    other.tell('full', 'video'); // opened while on the temporary one
    await other.shown('video');
    await until(() => wm.n_workspaces === 6);
    await sleep(700);
    check('a second one gets another', names(ext) === 'Code|Web|One|Other|Music|Mail' && where('video') === 3, `${names(ext)} ${where('video')}`);
    one.tell('close', 'game');
    await until(() => wm.n_workspaces === 5);
    await sleep(500);
    check('closing one in the background leaves the other in front', names(ext) === 'Code|Web|Other|Music|Mail' && where('video') === active(),
        `${names(ext)} ${active()}`);
    other.tell('unfullscreen', 'video');
    await back();
    check('home is the lasting workspace, not the other temporary one', where('video') === 1 && names(ext) === ALL, `${where('video')} ${names(ext)}`);

    // things the user does in between
    const full = async () => {
        find('video').activate(now());
        await sleep(400);
        other.tell('fullscreen', 'video');
        await until(() => wm.n_workspaces === 5);
        await sleep(800);
    };
    await full();
    ext._workspaces.move(1, 4); // its old workspace moves to the end
    await sleep(500);
    other.tell('unfullscreen', 'video');
    await back();
    check('finds its workspace after a reorder', names(ext) === 'Code|Music|Mail|Web' && where('video') === 3, `${names(ext)} ${where('video')}`);
    await full();
    ext._workspaces.remove(3); // its old workspace is deleted
    await sleep(500);
    other.tell('unfullscreen', 'video');
    await until(() => wm.n_workspaces === 3);
    await sleep(700);
    check('its workspace was deleted: it goes to the one before', names(ext) === 'Code|Music|Mail' && where('video') === 2, `${names(ext)} ${where('video')}`);
    ext._workspaces.create();
    ext._workspaces.rename(at(3), 'Web');
    await sleep(500);
    find('video').change_workspace_by_index(3, false);
    await full();
    find('neighbour').change_workspace(find('video').get_workspace());
    other.tell('unfullscreen', 'video');
    await sleep(1500);
    check('a workspace the user put a window in stays', wm.n_workspaces === 5 && where('video') === 3 && where('neighbour') === 4 && stored() === 0,
        `${names(ext)} ${where('video')} ${where('neighbour')} ${stored()}`);
    ext._workspaces.remove(4);
    await sleep(500);
    await full();
    find('video').change_workspace_by_index(0, false); // the user moves the fullscreen window itself
    await sleep(300);
    other.tell('unfullscreen', 'video');
    await until(() => wm.n_workspaces === 4);
    await sleep(500);
    check('a window the user moved stays there', where('video') === 0 && wm.n_workspaces === 4, `${where('video')} ${wm.n_workspaces}`);

    // sticky, limit
    find('video').stick();
    find('video').activate(now());
    other.tell('fullscreen', 'video');
    await sleep(1500);
    check('a pinned window keeps out of it', wm.n_workspaces === 4);
    other.tell('unfullscreen', 'video');
    await sleep(500);
    find('video').unstick();
    find('video').change_workspace_by_index(1, false);
    await go(1);
    while (wm.n_workspaces < 36)
        wm.append_new_workspace(false, now());
    await sleep(500);
    other.tell('fullscreen', 'video');
    await sleep(1500);
    check('with 36 workspaces it just goes fullscreen', wm.n_workspaces === 36 && where('video') === 1);
    other.tell('unfullscreen', 'video');
    while (wm.n_workspaces > 4)
        wm.remove_workspace(at(wm.n_workspaces - 1), now());
    await sleep(500);

    // the session is saved meanwhile
    await full();
    const {windows} = ext._session.save();
    check('a layout saved meanwhile is valid', windows === 2);
    await press(...KEY.assign);
    check('assigning from the temporary workspace means the lasting one',
        settings.get_value('assignments').deepUnpack()['test.Other.desktop'] === ext._workspaces.id(1),
        JSON.stringify(settings.get_value('assignments').deepUnpack()));
    await press(...KEY.assign);

    // screen lock: extensions are turned off and on again
    const lock = async () => {
        Main.sessionMode.pushMode('unlock-dialog');
        await until(() => !ext._modules, 5000);
        await sleep(300);
    };
    const unlock = async () => {
        Main.sessionMode.popMode('unlock-dialog');
        await until(() => ext._modules?.get('flow'), 5000);
        await sleep(1000);
    };
    const during = names(ext);
    await lock();
    check('locked: the workspace stays', wm.n_workspaces === 5 && stored() === 1, wm.n_workspaces);
    await unlock();
    check('unlocked: nothing changed', names(ext) === during && where('video') === active() && !!part(), `${names(ext)}`);
    other.tell('unfullscreen', 'video');
    await back();
    check('and it is still cleaned up later', wm.n_workspaces === 4 && where('video') === 1 && stored() === 0, `${names(ext)} ${where('video')}`);
    await full();
    await lock();
    other.tell('unfullscreen', 'video');
    await sleep(500);
    await unlock();
    await back();
    check('left fullscreen while locked', wm.n_workspaces === 4 && where('video') === 1 && stored() === 0, names(ext));
    await full();
    await lock();
    other.tell('close', 'video');
    await sleep(500);
    await unlock();
    await back();
    check('closed while locked', wm.n_workspaces === 4 && stored() === 0 && active() === 1, `${names(ext)} ${active()}`);

    // after a logout: the workspace is there, the window is not
    const left = ext._workspaces;
    left.create();
    left.rename(at(4), 'Leftover');
    settings.set_value('temporary-workspaces', new GLib.Variant('a(sst)', [[left.id(4), left.id(0), 12345], ['nowhere', '', 0]]));
    await go(0);
    await lock();
    await unlock();
    check('a leftover from the last session is removed', wm.n_workspaces === 4 && !names(ext).includes('Leftover') && stored() === 0 && active() === 0,
        `${names(ext)} ${stored()}`);
    check('the saved names have no leftovers', ext._settings.get_value('workspaces').n_children() === 4);

    // switched off
    await go(1);
    await other.open('video');
    await full();
    settings.set_boolean('fullscreen-workspaces', false);
    await back();
    check('switched off: everything goes home, the window stays fullscreen', wm.n_workspaces === 4 && where('video') === 1 &&
        find('video').is_fullscreen(), `${names(ext)} ${where('video')}`);
    settings.set_boolean('fullscreen-workspaces', true);
    await sleep(1000);
    check('switched on: what is open is left alone', wm.n_workspaces === 4);
    const trace = await leftovers(ext, 20);
    check('20 times on and off leaves nothing', trace === '' && wm.n_workspaces === 4, trace);
    await shot('flow-fullscreen-end');
}
