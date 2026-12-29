// SPDX-License-Identifier: GPL-2.0-or-later
// Everything of ours that runs on the lock screen runs through wrap(), and everything it leaves behind is noted with
// undo(). The first thing that goes wrong, wherever it is, takes all of it away and GNOME's lock screen is as it was.
import Gio from 'gi://Gio';

// The kind of error and our own line. Never the message: it can hold a file name.
export const describe = e => `${e?.name ?? 'error'} at ${/(\w+\.js):(\d+)/.exec(e?.stack ?? '')?.[0] ?? 'an unknown place'}`;

export class Guard {
    constructor() {
        this.cancellable = new Gio.Cancellable();
        this._steps = [];
    }

    // fn, but safe to hand to GNOME; it does nothing any more after close()
    wrap(fn) {
        return (...args) => {
            if (this.closed)
                return undefined;
            try {
                const result = fn(...args);
                result?.catch?.(e => this.fail(e));
                return result;
            } catch (e) {
                this.fail(e);
                return undefined;
            }
        };
    }

    undo(step) {
        if (this.closed)
            this._run(step); // closed while something was still starting
        else
            this._steps.push(step);
    }

    connect(object, signal, fn) {
        const id = object.connect(signal, this.wrap(fn));
        this.undo(() => object.disconnect(id));
    }

    // for after an await that does not take the cancellable
    check() {
        this.cancellable.set_error_if_cancelled();
    }

    close() {
        this.closed = true;
        this.cancellable.cancel();
        while (this._steps.length)
            this._run(this._steps.pop());
    }

    _run(step) {
        try {
            step();
        } catch (e) {
            console.error(`Spaces Lock: could not clean up completely: ${describe(e)}`);
        }
    }

    fail(e) {
        if (this.closed)
            return;
        console.error(`Spaces Lock: left the lock screen to GNOME: ${describe(e)}`);
        this.close();
    }
}
