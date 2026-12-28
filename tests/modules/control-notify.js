// Control: notifications grouped by app and a short history (I6).
// run: GLASS=0
// run: GLASS=1
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {check, press, shot, sleep, until} from '../harness/lib.js';
import {part, prefix, start} from './control.js';

const sources = new Map();
function notify(app, title, body = 'Body', {urgent = false, actions = []} = {}) {
    if (!Main.messageTray.getSources().includes(sources.get(app))) {
        const source = new MessageTray.Source({title: app, iconName: 'mail-unread-symbolic'});
        Main.messageTray.add(source);
        sources.set(app, source);
    }
    const source = sources.get(app);
    const n = new MessageTray.Notification({source, title, body, urgency: urgent ? MessageTray.Urgency.CRITICAL : MessageTray.Urgency.NORMAL});
    actions.forEach(a => n.addAction(a, () => {}));
    source.addNotification(n);
    return n;
}

const menu = () => Main.panel.statusArea.dateMenu;
const list = () => menu()._messageList._notificationSection._list;
const rows = () => list().get_children();
const kinds = () => rows().map(r => r.child.constructor.name === 'GroupHeader' ? 'H' : r.visible ? 'm' : '-').join('');
const headers = () => rows().map(r => r.child).filter(c => c.constructor.name === 'GroupHeader');

async function clearAll() {
    menu()._messageList._notificationSection.clear();
    await until(() => rows().length === 0, 3000);
    sources.clear();
}

export async function run() {
    Main.overview.hide();
    const ext = await start(['grouping']);
    menu().menu.open();
    await sleep(500);
    check('control starts with grouping', !!part(ext, 'grouping'));

    notify('Chat', 'one');
    notify('Mail', 'mail one');
    notify('Chat', 'two');
    notify('Alarm', 'wake up', 'now', {urgent: true});
    notify('Chat', 'three', 'Body', {actions: ['Reply']});
    check('urgent first, then a group with a header, the rest hidden', await until(() => kinds() === 'mH' + 'm--', 3000) || await until(() => kinds() === 'mHm--m', 100), kinds());
    const order = rows().map(r => r.child.title ?? '');
    check('the newest of the group shows', rows().find(r => r.visible && r.child.title === 'three') !== undefined, order);
    check('the header counts and has a name for screen readers', headers()[0]?.title === '3 notifications' &&
        headers()[0].accessible_name.includes('Chat, 3 notifications'), headers()[0]?.accessible_name);
    check('the urgent one is not hidden and not grouped', rows()[0].visible && rows()[0].child.notification.urgency === MessageTray.Urgency.CRITICAL);
    const three = rows().map(r => r.child).find(m => m.title === 'three');
    check('only the actions the app offered', three._buttonBox.get_n_children() === 1 && three._buttonBox.get_first_child().label === 'Reply');
    await sleep(500);
    await shot(`${prefix}-notify-collapsed`);

    // expand with the keyboard, collapse by click
    headers()[0].grab_key_focus();
    await press(Clutter.KEY_Return);
    check('Enter expands the group', await until(() => !kinds().includes('-'), 2000), kinds());
    await sleep(500);
    await shot(`${prefix}-notify-expanded`);
    headers()[0].emit('clicked', 1);
    check('and it collapses again', await until(() => kinds().includes('-'), 2000), kinds());

    // an app updates one of its notifications: the group holds together
    const chat = sources.get('Chat').notifications;
    chat[0].set({body: 'updated'});
    const twice = rows().map(r => r.child).find(m => m.notification === chat[0]);
    const move = () => menu()._messageList._notificationSection.moveMessage(twice, 0, false);
    move();
    const first = part(ext, 'grouping')._timer;
    move();
    check('two quick updates leave one timer', first > 0 && !GLib.MainContext.default().find_source_by_id(first));
    await sleep(600);
    const names = rows().filter(r => r.visible).map(r => r.child.constructor.name);
    check('an updated one stays with its group', kinds().replace(/-/g, '').length === 4 && headers().length === 1, kinds());

    // clear one group with the keyboard
    headers()[0].grab_key_focus();
    await press(Clutter.KEY_Delete);
    check('Delete clears the group, not the rest', await until(() => headers().length === 0 && rows().length === 2, 3000), kinds());
    check('urgent and the other app are still there', rows().some(r => r.child.notification?.urgency === MessageTray.Urgency.CRITICAL) &&
        rows().some(r => r.child.title === 'mail one'));
    check('a group of one has no header', headers().length === 0);

    // many apps, Clear all
    for (let i = 0; i < 4; i++)
        notify('Chat', `again ${i}`);
    await until(() => headers().length === 1, 2000);
    menu()._messageList._clearButton.emit('clicked', 1);
    check('Clear leaves nothing, headers included', await until(() => rows().length === 0, 4000), kinds());
    sources.clear();

    // switched off in the middle: GNOME's list is whole again
    for (let i = 0; i < 3; i++)
        notify('Files', `f${i}`);
    await until(() => headers().length === 1, 2000);
    const settings = ext._modules.get('control')._settings;
    settings.set_boolean('grouping', false);
    await sleep(300);
    check('off: no header, nothing hidden', headers().length === 0 && rows().every(r => r.visible) && rows().length === 3, kinds());
    check('off: GNOME\'s own method is back', menu()._messageList._notificationSection.moveMessage === Object.getPrototypeOf(menu()._messageList._notificationSection).moveMessage);
    settings.set_boolean('grouping', true);
    await until(() => headers().length === 1, 2000);
    for (let i = 0; i < 20; i++) {
        settings.set_boolean('grouping', false);
        settings.set_boolean('grouping', true);
    }
    await sleep(500);
    check('20 rounds: one header', headers().length === 1 && rows().length === 4, kinds());
    await clearAll();

    // history
    settings.set_boolean('grouping', false);
    settings.set_boolean('history', true);
    await sleep(300);
    const history = part(ext, 'history');
    check('history is opt-in and off by default', settings.get_default_value('history').get_boolean() === false);
    const a = notify('Chat', '<b>secret</b> & more', 'to <i>dismiss</i>');
    const b = notify('Chat', 'expires');
    const c = notify('Mail', 'second');
    await sleep(200);
    a.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
    b.destroy(MessageTray.NotificationDestroyedReason.EXPIRED);
    c.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
    check('dismissed ones are kept, expired ones are not', history._memory.entries.length === 2 && history._memory.entries[0].title === 'second');
    history._button.checked = true;
    await sleep(600);
    const shown = history._section._list.get_children().map(r => r.child);
    check('they are listed, with markup shown as text', shown.length === 2 && shown[1].titleLabel.clutter_text.text === '<b>secret</b> & more', shown.map(m => m.titleLabel.clutter_text.text));
    check('with no actions', shown.every(m => !m._actionBin.child));
    await shot(`${prefix}-notify-history`);
    shown[1].close();
    await sleep(400);
    check('one can be removed from it', history._memory.entries.length === 1);
    for (let i = 0; i < 60; i++)
        notify(`Bulk${i}`, `n${i}`).destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
    check('at most 50', history._memory.entries.length === 50, history._memory.entries.length);
    history._section._clearButton.emit('clicked', 1);
    check('Clear history empties it', history._memory.entries.length === 0 && history._section._list.get_n_children() === 0);
    notify('Chat', 'one more').destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
    const memory = history._memory;
    settings.set_boolean('history', false);
    await sleep(300);
    check('off: forgotten, button and section gone', memory.entries.length === 0 && !part(ext, 'history'));
    await clearAll();
    menu().menu.close();
}
