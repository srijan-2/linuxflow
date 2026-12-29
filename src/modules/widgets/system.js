// SPDX-License-Identifier: GPL-2.0-or-later
// System (J1): processor, memory and disk. Read from /proc and Gio without blocking, every 2 s, and only while the
// widget can be seen: the timer starts when it appears and is gone when it is covered.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {after, Card, cancel} from './card.js';
import {cpuUsage, gigabytes, memory} from './logic.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'query_filesystem_info_async', 'query_filesystem_info_finish');

const EVERY = 2000; // ms
const read = async path => new TextDecoder().decode((await Gio.File.new_for_path(path).load_contents_async(null))[0]);

class Meter {
    constructor(name, width) {
        this._width = width;
        this.actor = new St.BoxLayout({vertical: true, x_expand: true, style_class: 'sp-widget-meter'});
        const row = new St.BoxLayout({x_expand: true});
        this._value = new St.Label({style_class: 'sp-text', x_align: Clutter.ActorAlign.END, x_expand: true});
        row.add_child(new St.Label({text: name, style_class: 'sp-soft'}));
        row.add_child(this._value);
        this._fill = new St.Widget({style_class: 'sp-lume sp-widget-fill', x_expand: true, x_align: Clutter.ActorAlign.START});
        const track = new St.Widget({style_class: 'sp-chip sp-widget-track', layout_manager: new Clutter.BinLayout(), width});
        track.add_child(this._fill);
        this.actor.add_child(row);
        this.actor.add_child(track);
        this.set(null, '…');
    }

    set(percent, text) {
        this._value.text = text;
        this._fill.width = percent === null ? 0 : Math.max(4, Math.round(this._width * Math.min(percent, 100) / 100));
    }
}

export class System extends Card {
    constructor(size, theme) {
        super('system', size, theme);
        const [width] = this.inner;
        this._cpu = new Meter('Processor', width);
        this._mem = new Meter('Memory', width);
        this._disk = new Meter('Disk', width);
        const meters = new St.BoxLayout({vertical: true, y_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'sp-widget-meters'});
        [this._cpu, this._mem, this._disk].forEach(m => meters.add_child(m.actor));
        this.actor.add_child(meters);
        this._cancel = null;
    }

    start() {
        this._cpuState = null;
        this._cancel = new Gio.Cancellable();
        this._read(this._cancel);
    }

    stop() {
        this._cancel?.cancel();
        this._cancel = null;
        cancel(this._timer);
        this._timer = null;
    }

    async _read(cancellable) {
        try {
            const [stat, info, disk] = await Promise.all([read('/proc/stat'), read('/proc/meminfo'),
                Gio.File.new_for_path(GLib.get_home_dir()).query_filesystem_info_async(
                    'filesystem::size,filesystem::free', GLib.PRIORITY_DEFAULT, cancellable)]);
            if (cancellable.is_cancelled())
                return;
            const {state, percent} = cpuUsage(this._cpuState, stat);
            this._cpuState = state;
            this._cpu.set(percent, percent === null ? '…' : `${percent} %`);
            const ram = memory(info);
            if (ram)
                this._mem.set(100 * ram.used / ram.total, this.compact ? `${Math.round(100 * ram.used / ram.total)} %` : `${gigabytes(ram.used)} of ${gigabytes(ram.total)}`);
            const [size, free] = ['filesystem::size', 'filesystem::free'].map(a => Number(disk.get_attribute_uint64(a)));
            if (size > 0)
                this._disk.set(100 * (size - free) / size, this.compact ? `${Math.round(100 * (size - free) / size)} %` : `${gigabytes(size - free)} of ${gigabytes(size)}`);
        } catch (e) {
            if (cancellable.is_cancelled())
                return;
            console.warn(`Spaces: cannot read system numbers: ${e.message}`);
        }
        if (!cancellable.is_cancelled())
            this._timer = after(EVERY, () => this._read(cancellable));
    }
}
