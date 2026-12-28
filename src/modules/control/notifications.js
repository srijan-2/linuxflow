// SPDX-License-Identifier: GPL-2.0-or-later
// Notifications (I6), added to GNOME's own list in the date menu rather than replacing it.
// Grouping: the messages stay GNOME's (actions, urgency, keys, names); this only puts those of one app next to each
// other, adds a header in front of two or more, and hides all but the newest while the group is closed. Urgent ones are
// never grouped. History: dismissed notifications kept in memory, opt-in, and gone when the module stops.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import St from 'gi://St';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageList from 'resource:///org/gnome/shell/ui/messageList.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {History as Memory, plan} from './logic.js';

const MOVE_TIME = 150; // GNOME eases an updated message out and in over 100 ms, then moves it

// The list in the date menu; nothing public reaches it
function lists() {
    const messages = Main.panel.statusArea.dateMenu?._messageList;
    if (!messages?._notificationSection?._list || !messages._addSection)
        throw new Error('GNOME\'s notification list is not where it was expected');
    return {messages, section: messages._notificationSection};
}

const GroupHeader = GObject.registerClass(
class GroupHeader extends MessageList.Message {
    constructor(source, toggle, clear) {
        super(source);
        this._source = source;
        this._toggle = toggle;
        this._clear = clear;
        // NotificationSection reads this from every message it holds
        this.notification = {urgency: MessageTray.Urgency.NORMAL, acknowledged: true};
        this._header.closeButton.visible = true;
        this._header.closeButton.accessible_name = 'Clear this group';
        this._header.closeButton.can_focus = true;
    }

    // "Clear" of the whole list must leave the header to the group's own messages
    canClose() {
        return false;
    }

    close() {
        this._clear(this._source);
    }

    expand() {
        this._toggle(this._source, true);
    }

    unexpand() {
        this._toggle(this._source, false);
    }

    vfunc_clicked() {
        this._toggle(this._source, !this.expanded);
    }

    _updateExpandButton() {
        this._header.expandButton.opacity = 255;
    }

    vfunc_key_press_event(event) {
        const key = event.get_key_symbol();
        if (key === Clutter.KEY_Delete || key === Clutter.KEY_KP_Delete || key === Clutter.KEY_BackSpace) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_press_event(event);
    }

    update(count, open) {
        this.expanded = open;
        this.title = `${count} notifications`;
        this.body = open ? 'All shown' : `${count - 1} older hidden`;
        this._header.expandButton.rotation_angle_z = open ? 180 : 0;
        this._header.expandButton.accessible_name = open ? 'Show only the newest' : 'Show all';
        this.accessible_name = `${this._source.title ?? 'Unknown app'}, ${count} notifications, ${open ? 'all shown' : 'newest shown'}`;
    }
});

export class Grouping {
    enable() {
        const {section} = lists();
        this._section = section;
        this._open = new Set(); // sources whose group is shown in full
        this._headers = new Map();
        this._inject = new InjectionManager();
        // an updated notification moves to the top; let GNOME finish, then put it back with its group
        this._inject.overrideMethod(section, 'moveMessage', original => (...args) => {
            original.call(section, ...args);
            this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, MOVE_TIME, () => {
                this._timer = 0;
                this._regroup();
                return GLib.SOURCE_REMOVE;
            });
        });
        section._list.connectObject('child-added', () => this._schedule(), 'child-removed', () => this._schedule(), this);
        this._regroup();
    }

    disable() {
        this._inject?.clear();
        this._section?._list.disconnectObject(this);
        if (this._timer)
            GLib.source_remove(this._timer);
        if (this._later)
            global.compositor.get_laters().remove(this._later);
        this._timer = this._later = 0;
        // the row, not the message: a message that is destroyed first destroys its row, which destroys it again
        this._headers?.forEach(header => header.get_parent().destroy());
        this._section?._list.get_children().forEach(item => (item.visible = true));
        this._section = this._headers = this._open = this._inject = null;
    }

    _schedule() {
        if (this._busy || this._later)
            return;
        this._later = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._later = 0;
            this._regroup();
            return GLib.SOURCE_REMOVE;
        });
    }

    _toggle(source, open) {
        this._open[open ? 'add' : 'delete'](source);
        this._regroup();
    }

    _clear(source) {
        this._section._list.get_children().map(item => item.child)
            .filter(m => m.notification?.source === source && m.canClose()).forEach(m => m.close());
    }

    _regroup() {
        const list = this._section._list;
        const rows = list.get_children().filter(item => !(item.child instanceof GroupHeader));
        // a message that is closing has no notification any more; it stays where it is until it is gone
        const plain = rows.map(row => ({
            source: row.child.notification?.source ?? row,
            urgent: row.child.notification?.urgency === MessageTray.Urgency.CRITICAL,
        }));
        const order = plan(plain, this._open);
        const wanted = new Set(order.filter(e => e.header).map(e => e.header));
        for (const [source, header] of this._headers) {
            if (!wanted.has(source)) {
                this._headers.delete(source);
                this._open.delete(source);
                header.get_parent().destroy();
            }
        }

        this._busy = true; // adding a header must not start another round
        let header = null;
        order.forEach((entry, index) => {
            let row;
            if (entry.header) {
                header = this._headers.get(entry.header);
                if (!header) {
                    header = new GroupHeader(entry.header, (s, open) => this._toggle(s, open), s => this._clear(s));
                    this._headers.set(entry.header, header);
                    this._section.addMessageAtIndex(header, index, false);
                }
                header.update(entry.count, entry.open);
                row = header.get_parent();
            } else {
                row = rows[entry.item];
                if (entry.hidden && row.child.has_key_focus())
                    header?.grab_key_focus();
                row.visible = !entry.hidden;
            }
            if (list.get_child_at_index(index) !== row)
                list.set_child_at_index(row, index);
        });
        this._busy = false;
    }
}

const Dismissed = GObject.registerClass(
class Dismissed extends MessageList.Message {
    canClose() {
        return true;
    }
});

const HistorySection = GObject.registerClass(
class HistorySection extends MessageList.MessageListSection {
    constructor(memory) {
        super();
        this._memory = memory;
        this._shown = false;
        this._clearButton = new St.Button({
            style_class: 'message-list-clear-button button', label: 'Clear history', can_focus: true,
            x_align: Clutter.ActorAlign.END, visible: false,
        });
        this._clearButton.connect('clicked', () => {
            memory.clear();
            this.refresh();
        });
        this.add_child(this._clearButton);
    }

    // "Clear" of the notification list is not ours to answer
    clear() {}

    set shown(on) {
        this._shown = on;
        this.refresh();
    }

    _shouldShow() {
        return this._shown && !this.empty;
    }

    refresh() {
        this._list.get_children().forEach(item => item.destroy());
        for (const entry of this._memory.entries) {
            const source = new MessageList.Source();
            source.set({title: entry.app ?? '', icon: entry.appIcon});
            const message = new Dismissed(source);
            message.set({title: entry.title, body: entry.body, icon: entry.icon, datetime: entry.time});
            message.connect('close', () => this._memory.remove(entry));
            this.addMessage(message, false);
        }
        this._clearButton.visible = this._shown && this._memory.entries.length > 0;
        this._sync();
    }
});

export class History {
    enable() {
        const {messages} = lists();
        this._memory = new Memory(50);
        this._watched = new Set();
        this._section = new HistorySection(this._memory);
        messages._addSection(this._section);
        const controls = messages._clearButton.get_parent();
        this._button = new St.Button({
            style_class: 'message-list-clear-button button', label: 'Dismissed', toggle_mode: true, can_focus: true,
            accessible_name: 'Show dismissed notifications', x_align: Clutter.ActorAlign.END,
        });
        this._button.connect('notify::checked', () => {
            this._section.shown = this._button.checked;
            // the placeholder says "No Notifications" unless a section shows something
        });
        controls.insert_child_below(this._button, messages._clearButton);
        const watchSource = source => {
            source.notifications?.forEach(n => this._watch(n));
            source.connectObject('notification-added', (_s, n) => this._watch(n), this);
        };
        Main.messageTray.connectObject('source-added', (_t, source) => watchSource(source), this);
        Main.messageTray.getSources().forEach(watchSource);
    }

    disable() {
        Main.messageTray.disconnectObject(this);
        Main.messageTray.getSources().forEach(source => source.disconnectObject(this));
        this._watched?.forEach(n => n.disconnectObject(this));
        this._button?.destroy();
        this._section?.destroy();
        this._memory?.clear();
        this._memory = this._watched = this._button = this._section = null;
    }

    _watch(notification) {
        if (this._watched.has(notification))
            return;
        this._watched.add(notification);
        notification.connectObject('destroy', (n, reason) => {
            this._watched.delete(n);
            if (reason !== MessageTray.NotificationDestroyedReason.DISMISSED)
                return;
            this._memory.add({
                app: n.source?.title, appIcon: n.source?.icon, title: n.title, body: n.body, icon: n.gicon,
                time: n.datetime ?? GLib.DateTime.new_now_local(),
            });
            this._section.refresh();
        }, this);
    }
}
