// SPDX-License-Identifier: GPL-2.0-or-later
// Flow: recent workspace (A11), workspace search (A14), sticky windows (A16), recent-use order (A18).
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, press, shot, sleep, type, until} from '../harness/lib.js';
import {active, at, Client, go, KEY, leftovers, names, setup, wm} from './flow/client.js';

export async function run() {
    const {ext, settings} = await setup();
    let flow = ext._modules.get('flow');
    const now = () => global.get_current_time();
    check('Flow runs', !!flow && ext._modules.errors.size === 0, [...ext._modules.errors].join());
    const recent = async () => {
        await press(...KEY.recent);
        await sleep(500);
    };

    // A11
    await go(0);
    await go(2);
    await recent();
    check('back to the previous workspace', active() === 0, active());
    await recent();
    check('and forth again', active() === 2, active());
    ext._workspaces.move(0, 3); // Web Music Mail Code; Music stays active
    await sleep(300);
    check('order for the test', names(ext) === 'Web|Music|Mail|Code' && active() === 1, `${names(ext)} ${active()}`);
    await recent();
    check('follows a reordered workspace', active() === 3, active());
    await go(0); // Web, from Code
    ext._workspaces.remove(3); // Code
    await sleep(300);
    await recent();
    check('skips a deleted one', ext._workspaces.name(active()) === 'Music', ext._workspaces.name(active()));
    ext._settings.set_boolean('module-flow', false);
    ext._settings.set_boolean('module-flow', true); // what a screen lock does
    flow = ext._modules.get('flow');
    await sleep(200); // Mutter takes up a new shortcut a moment later
    await recent();
    check('still known after off and on', ext._workspaces.name(active()) === 'Web', ext._workspaces.name(active()));
    ext._workspaces.create();
    ext._workspaces.rename(at(3), 'Code');

    // A16
    const one = await (await new Client('One').start()).open('one');
    one.activate(now());
    await sleep(300);
    await press(...KEY.sticky);
    check('a shortcut pins the window', one.is_on_all_workspaces());
    await sleep(300);
    await shot('flow-toast');
    check('and says so', flow._toast._box?.accessible_name === 'One is on all workspaces', flow._toast._box?.accessible_name);
    Main.overview.show();
    await sleep(1200);
    const cards = [...ext._shelf._cards.values()];
    check('every card shows the pin', cards.length === 4 && cards.every(c => c.badge.visible && c.badge.get_n_children() === 1));
    check('and tells it to screen readers', cards[0].caption.accessible_name.includes('has a pinned window'), cards[0].caption.accessible_name);
    await shot('flow-pin');
    one.unstick();
    await sleep(200);
    check('the pin goes away at once', cards.every(c => !c.badge.visible));

    // A14
    const search = Main.overview.searchController._searchResults;
    const provider = search._providers.find(p => p.id === 'spaces-workspaces');
    const found = () => Object.values(provider.display._resultDisplays).filter(d => d.get_parent()).map(d => d.metaInfo.name).join();
    await type('mail');
    check('typing a name offers the workspace', await until(() => found() === 'Mail', 4000), found());
    await sleep(500);
    await shot('flow-search');
    await press(Clutter.KEY_Escape);
    await sleep(400);
    await type('workspace mail');
    await until(() => found() === 'Mail', 4000);
    await sleep(600);
    await press(Clutter.KEY_Return);
    check('Enter switches there and closes the overview',
        await until(() => ext._workspaces.name(active()) === 'Mail' && !Main.overview.visible, 4000), ext._workspaces.name(active()));
    Main.overview.show();
    await sleep(800);
    await type('workspace 1');
    await sleep(900);
    check('"workspace 1" means the first', found() === 'Web', found());
    await press(Clutter.KEY_Return);
    check('Enter switches to it', await until(() => active() === 0 && !Main.overview.visible, 4000), active());
    settings.set_boolean('workspace-search', false);
    check('search can be turned off on its own', !search._providers.includes(provider) && ext._modules.get('flow') === flow);
    settings.set_boolean('workspace-search', true);

    // A18
    await go(2);
    const before = names(ext);
    await sleep(6500);
    check('no reordering unless asked for', names(ext) === before, names(ext));
    settings.set_boolean('recent-order', true);
    await go(3);
    await sleep(1000);
    await go(2);
    check('passing through does not count', names(ext) === before, names(ext));
    Main.overview.show();
    await sleep(6500);
    check('never while the overview is open', names(ext) === before, names(ext));
    Main.overview.hide();
    await sleep(5800);
    check('after a while the workspace is first, and still active', active() === 0 && names(ext) === 'Mail|Web|Music|Code',
        `${names(ext)} ${active()}`);
    await go(1);
    ext._session.running = true;
    await sleep(6500);
    check('never during a restore', names(ext) === 'Mail|Web|Music|Code', names(ext));
    ext._session.running = false;
    settings.set_boolean('recent-order', false);
    await sleep(6000);
    check('turned off it stops', names(ext) === 'Mail|Web|Music|Code', names(ext));

    // broken settings, then many times on and off
    settings.set_strv('recent-workspace', ['nonsense<<', '']);
    settings.set_value('assignments', new (await import('gi://GLib')).default.Variant('a{ss}', {'': '', 'no.such.app': 'gone'}));
    await sleep(200);
    check('broken values do no harm', !!ext._modules.get('flow'));
    settings.set_strv('recent-workspace', ['<Super>F1']);
    const left = await leftovers(ext, 20, async i => {
        ext._modules.get('flow')._toast.show('view-pin-symbolic', 'x');
        if (i % 5 === 0)
            await sleep(50);
    });
    check('20 times on and off leaves nothing', left === '', left);
    await recent();
    check('and it still works', active() !== 1, active());
}
