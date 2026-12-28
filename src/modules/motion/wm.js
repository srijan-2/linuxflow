// SPDX-License-Identifier: GPL-2.0-or-later
// How the window animations hook into GNOME's window manager.
//
// Mutter waits for one shellwm.completed_*() per effect. GNOME already guarantees that: a running effect is in a
// set (_minimizing, _mapping, ...), and whatever ends it calls _<effect>WindowDone(), which acts once per entry.
// Our animations are entered in the same sets and end through the same methods, so killing a window, a second
// effect or a workspace switch go down GNOME's own paths.
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';

import {WindowManager} from 'resource:///org/gnome/shell/ui/windowManager.js';

export const TYPES = [Meta.WindowType.NORMAL, Meta.WindowType.DIALOG, Meta.WindowType.MODAL_DIALOG];

// GNOME binds its handlers when it starts, so overriding the methods would change nothing: hold back the
// handler itself. Its handler is the first one. Returns what puts it back.
export function replaceHandler(signal, handler) {
    const wm = global.window_manager;
    const theirs = GObject.signal_handler_find(wm, {signalId: signal});
    if (!theirs)
        throw new Error(`GNOME does not handle ${signal}`);
    const ours = wm.connect(signal, handler);
    GObject.signal_handler_block(wm, theirs);
    return () => {
        GObject.signal_handler_unblock(wm, theirs);
        wm.disconnect(ours);
    };
}

// Calls before(actor) when a running effect in one of these sets ends, for whatever reason.
export function beforeDone(injections, sets, method, before) {
    injections.overrideMethod(WindowManager.prototype, method, original => function (shellwm, actor) {
        if (sets.some(set => this[set].has(actor)))
            before(actor);
        original.call(this, shellwm, actor);
    });
}

// Starts an animation that calls done() at its end. A mistake in it must not cost anyone a window.
export function guarded(start, done) {
    try {
        start(done);
    } catch (e) {
        logError(e, 'Spaces: a window animation was skipped');
        done();
    }
}

// A new effect on a window ends the running one first, in the same call. This hands the look of the old one to the
// new one, so the window goes on from where it is.
export class Handover {
    leave(actor, look) {
        this._left = {actor, look, time: GLib.get_monotonic_time()};
    }

    take(actor) {
        const left = this._left;
        this._left = null;
        return left?.actor === actor && GLib.get_monotonic_time() - left.time < 50000 ? left.look : null;
    }
}
