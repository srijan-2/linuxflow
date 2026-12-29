// SPDX-License-Identifier: GPL-2.0-or-later
// Reminders (J3): what is still to come today, read from GNOME's calendar service through the Shell's own event source
// (calendar.js). Read only. What an event says is plain text, never markup. The one timer drops events that are over,
// once a minute, and only while the widget can be seen.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {DBusEventSource} from 'resource:///org/gnome/shell/ui/calendar.js';

import {after, Card, cancel} from './card.js';
import {formatTime} from './clock.js';
import {plain, upcoming} from './logic.js';

// Tests put a source of their own here
export const source = {make: () => new DBusEventSource()};

const PAUSE = 500; // ms between a change and the new list

export class Reminders extends Card {
    constructor(size) {
        super('reminders', size);
        this._title = new St.Label({text: 'Today', style_class: 'sp-title', x_align: Clutter.ActorAlign.START});
        this._list = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'sp-widget-list'});
        this.actor.add_child(this._title);
        this.actor.add_child(this._list);
        this._source = source.make();
        this._source.connectObject('changed', () => this._later(), this);
        this._source.connectObject('notify::has-calendars', () => this._later(), this);
        this._render();
    }

    start() {
        this._render();
    }

    stop() {
        cancel(this._timer);
        cancel(this._soon);
        this._timer = this._soon = null;
    }

    // A calendar can change many times a second, while it is filled for example; start() catches up with the rest.
    _later() {
        if (this.seen)
            this._soon ||= after(PAUSE, () => {
                this._soon = null;
                this._render();
            });
    }

    _render() {
        cancel(this._timer);
        this._timer = null;
        const now = new Date();
        const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        this._source.requestRange(new Date(now.getFullYear(), now.getMonth(), now.getDate()), end);
        this._list.destroy_all_children();
        const events = upcoming(this._source.getEvents(now, end), now, this.compact ? 2 : 5);
        const line = (text, style) => this._list.add_child(new St.Label({text, style_class: style, x_align: Clutter.ActorAlign.START}));
        if (!events.length)
            line(this._source.hasCalendars ? 'Nothing more today' : 'No calendar is set up in GNOME', 'sp-soft');
        for (const e of events) {
            const when = e.allDay ? 'All day' : formatTime(GLib.DateTime.new_from_unix_local(e.date.getTime() / 1000));
            const row = new St.BoxLayout({style_class: 'sp-widget-event', x_expand: true});
            row.add_child(new St.Label({text: when, style_class: 'sp-soft sp-widget-when'}));
            const text = new St.Label({text: plain(e.summary), style_class: 'sp-text', x_expand: true});
            text.clutter_text.ellipsize = 3; // end
            row.add_child(text);
            this._list.add_child(row);
        }
        this.actor.accessible_name = `Reminders, ${events.length} to come today`;
        if (this.seen)
            this._timer = after(60000 - (Date.now() % 60000) + 20, () => this._render());
    }

    destroy() {
        this._source.disconnectObject(this);
        this._source.destroy();
        super.destroy();
    }
}
