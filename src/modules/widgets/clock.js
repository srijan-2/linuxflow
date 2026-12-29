// SPDX-License-Identifier: GPL-2.0-or-later
// Clock and Calendar (J1). The time follows GNOME's 12/24 h setting and time zone; seconds are never shown, so the one
// timer wakes once a minute, on the minute, and only while the widget can be seen.
// shortcut: after a suspend without a lock the time is up to a minute old, use GnomeDesktop.WallClock if that is noticed.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {after, Card, cancel} from './card.js';
import {monthGrid} from './logic.js';

let interface_; // GNOME's 12/24 h setting, opened when first needed
const gnome = () => (interface_ ??= new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}));

// A time of day the way GNOME is set to show it, never with seconds
export const formatTime = dt => dt.format(gnome().get_string('clock-format') === '12h' ? '%-I:%M %p' : '%H:%M').trim();

const toMinute = at => 60000 - (at.get_second() * 1000 + at.get_microsecond() / 1000) + 20; // ms
const now = () => GLib.DateTime.new_now(GLib.TimeZone.new_local());
const label = (text, style) => new St.Label({text, style_class: style, x_align: Clutter.ActorAlign.START});

export class Clock extends Card {
    constructor(size) {
        super('clock', size);
        this._time = new St.Label({style_class: 'sp-display sp-widget-time', y_align: Clutter.ActorAlign.CENTER});
        this._date = label('', 'sp-soft');
        const both = new St.BoxLayout({vertical: true, y_align: Clutter.ActorAlign.CENTER, y_expand: true});
        both.add_child(this._time);
        both.add_child(this._date);
        this.actor.add_child(both);
        gnome().connectObject('changed::clock-format', () => this.seen && this.start(), this);
        // the time zone is the file /etc/localtime points to
        this._zone = Gio.File.new_for_path('/etc/localtime').monitor_file(Gio.FileMonitorFlags.NONE, null);
        this._zone.connect('changed', () => this.seen && this.start());
    }

    start() {
        cancel(this._timer);
        const at = now();
        this._time.text = formatTime(at);
        this._date.text = at.format('%A %-d %B');
        this.actor.accessible_name = `Clock, ${this._time.text}, ${this._date.text}`;
        this._timer = after(toMinute(at), () => this.start());
    }

    stop() {
        cancel(this._timer);
        this._timer = null;
    }

    destroy() {
        gnome().disconnectObject(this);
        this._zone.cancel();
        super.destroy();
    }
}

export class Calendar extends Card {
    constructor(size) {
        super('calendar', size);
        this._head = label('', 'sp-title');
        this._grid = new St.Widget({layout_manager: new Clutter.GridLayout({column_homogeneous: true}), x_expand: true,
            style_class: 'sp-widget-month'});
        this.actor.add_child(this._head);
        this.actor.add_child(this._grid);
    }

    start() {
        cancel(this._timer);
        const at = now();
        // every minute, not once at midnight: timers stand still in suspend, and the time zone can change
        this._timer = after(toMinute(at), () => this.start());
        const shown = at.format('%F');
        if (shown === this._shown)
            return;
        this._shown = shown;
        const [year, month, day] = [at.get_year(), at.get_month() - 1, at.get_day_of_month()];
        const start = Shell.util_get_week_start();
        this._head.text = at.format('%B %Y');
        this._grid.destroy_all_children();
        const layout = this._grid.layout_manager;
        const cell = (text, column, row, style) => layout.attach(new St.Label({
            text, style_class: `sp-widget-day ${style}`, x_align: Clutter.ActorAlign.CENTER, x_expand: true}), column, row, 1, 1);
        for (let i = 0; i < 7; i++)
            cell(GLib.DateTime.new_local(2023, 1, 1 + (start + i) % 7, 0, 0, 0).format('%a').slice(0, 2), i, 0, 'sp-small');
        monthGrid(year, month, start).forEach((week, row) => week.forEach((n, i) => {
            if (n)
                cell(`${n}`, i, row + 1, n === day ? 'sp-badge sp-widget-today' : 'sp-text');
        }));
        this.actor.accessible_name = `Calendar, ${at.format('%A %-d %B %Y')}`;
    }

    stop() {
        cancel(this._timer);
        this._timer = null;
    }
}
