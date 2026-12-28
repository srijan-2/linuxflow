// SPDX-License-Identifier: GPL-2.0-or-later
// Turns the optional parts of Spaces on and off, each on its own.
// A module is a class: constructor(context) does nothing visible, enable() starts it, and disable()
// must cope with an enable() that stopped half way. One failing module never takes the others down.
// A module that changes something outside Spaces which outlives it also has a static giveBack(context): it puts that
// back, and is called when the module is off without having been turned off (a crash, a failed start).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const SETTLE = 20; // s the Shell must survive before newly started modules count as safe

export class Modules {
    constructor(settings, registry, context) {
        this._settings = settings;
        this._registry = registry;
        this._context = context;
        this._running = new Map();
        this.errors = new Map(); // name -> message, for modules that did not start
    }

    start() {
        const names = Object.keys(this._registry);
        this._blameCrash();
        for (const name of names)
            this._settings.connectObject(`changed::module-${name}`, () => this._sync(name), this);
        // no clean goodbye after a crash: that is how the next login knows
        global.connectObject('shutdown', () => this._trust(), this);

        const wanted = names.filter(name => this._settings.get_boolean(`module-${name}`));
        if (!wanted.length)
            return;
        this._settings.set_strv('starting', wanted);
        Gio.Settings.sync(); // on disk before anything can crash
        this._settle = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, SETTLE, () => {
            this._settle = 0;
            this._trust();
            return GLib.SOURCE_REMOVE;
        });
        wanted.forEach(name => this._sync(name));
    }

    destroy() {
        this._settings.disconnectObject(this);
        global.disconnectObject(this);
        for (const name of [...this._running.keys()].reverse())
            this._stop(name);
        this._trust();
    }

    get(name) {
        return this._running.get(name) ?? null;
    }

    _trust() {
        if (this._settle)
            GLib.source_remove(this._settle);
        this._settle = 0;
        this._settings.reset('starting');
        Gio.Settings.sync();
    }

    // The Shell stopped without a goodbye while these were starting: leave them off until asked for again.
    _blameCrash() {
        const suspects = this._settings.get_strv('starting').filter(name => name in this._registry);
        if (!suspects.length)
            return;
        suspects.forEach(name => {
            this._settings.set_boolean(`module-${name}`, false);
            this._giveBack(name);
        });
        this._settings.reset('starting');
        console.warn(`Spaces: the Shell stopped while starting ${suspects.join(', ')}; they are now off`);
        Main.notify('Spaces started in safe mode',
            `GNOME Shell stopped unexpectedly last time, so these were turned off: ${suspects.join(', ')}. ` +
            'Turn them on again in Spaces preferences.');
    }

    _sync(name) {
        const on = this._settings.get_boolean(`module-${name}`);
        if (on === this._running.has(name))
            return;
        if (!on) {
            this._stop(name);
            return;
        }
        this.errors.delete(name);
        let module;
        try {
            module = new this._registry[name](this._context);
            this._running.set(name, module);
            module.enable();
        } catch (e) {
            logError(e, `Spaces: ${name} could not start`);
            this.errors.set(name, e.message);
            this._stop(name);
            this._giveBack(name);
            Main.notifyError(`Spaces: ${name} could not start`, 'The rest of Spaces keeps working. Details are in the system log.');
        }
    }

    _giveBack(name) {
        try {
            this._registry[name].giveBack?.(this._context);
        } catch (e) {
            logError(e, `Spaces: ${name} could not give back what it had taken`);
        }
    }

    _stop(name) {
        const module = this._running.get(name);
        this._running.delete(name);
        try {
            module?.disable();
        } catch (e) {
            logError(e, `Spaces: ${name} did not stop cleanly`);
        }
    }
}
