// SPDX-License-Identifier: GPL-2.0-or-later
// What every widget shares: a surface of its own size, "seen" (the module says whether anyone can see it, and only
// then does it start its timers), and timers that are all counted so a test can prove none runs while covered.
import GLib from 'gi://GLib';
import St from 'gi://St';


import {CELL, GAP, KINDS} from './logic.js';

export const timers = new Set(); // every timer any widget has right now

export function after(ms, fn) {
    const timer = {id: 0};
    timer.id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(1, ms), () => {
        timers.delete(timer);
        timer.id = 0;
        fn();
        return GLib.SOURCE_REMOVE;
    });
    timers.add(timer);
    return timer;
}

export function cancel(timer) {
    if (!timer)
        return;
    timers.delete(timer);
    if (timer.id)
        GLib.source_remove(timer.id);
    timer.id = 0;
}

export const PADDING = 12; // logical px, inside a widget: .sp-widget in stylesheet.css

// Sizes written in JS are real pixels, but CSS is scaled by the theme: multiply ours by this
export const scale = () => St.ThemeContext.get_for_stage(global.stage).scale_factor;

export class Card {
    // Subclasses fill this.actor and implement start() and stop().
    // shortcut: no blur behind a widget. The cards live inside the window group, which the backdrop clones, and a clone of
    // what contains it crashed the Shell; so the solid surface is used, which is readable over any wallpaper. Do better
    // by blurring only a clone of the wallpaper.
    constructor(kind, size) {
        this.kind = kind;
        this.size = size;
        this.seen = false;
        const [w, h] = KINDS[kind].sizes[size];
        this.scale = scale();
        this.inner = [w * CELL - GAP - 2 * PADDING - 2, h * CELL - GAP - 2 * PADDING - 2].map(v => v * this.scale);
        this.actor = new St.BoxLayout({
            style_class: `sp-surface-low sp-widget sp-widget-${kind}`, vertical: true, visible: false,
            accessible_name: KINDS[kind].title,
        });
        this.actor.set_size((w * CELL - GAP) * this.scale, (h * CELL - GAP) * this.scale);
    }

    get compact() {
        return this.size === 'small';
    }

    // The module found out whether this can be seen at all
    setSeen(on) {
        if (on === this.seen)
            return;
        this.seen = on;
        this.actor.visible = on;
        if (on)
            this.start();
        else
            this.stop();
    }

    start() {}
    stop() {}

    destroy() {
        this.seen = false;
        this.stop();
        this.actor.destroy();
    }
}
