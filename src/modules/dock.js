// SPDX-License-Identifier: GPL-2.0-or-later
// The dock, and the one rule before everything else: never two of them.
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

import {Bar} from './dock/bar.js';
import {giveBack, names, RIVALS, switchedOff, switchOff} from './dock/rivals.js';

// Also true for one that GNOME is about to start, or has not quite stopped, so there is no moment with two docks.
function isOn(id) {
    const {enabled, state} = Main.extensionManager.lookup(id) ?? {};
    return enabled && ![ExtensionState.ERROR, ExtensionState.OUT_OF_DATE].includes(state) ||
        [ExtensionState.ACTIVE, ExtensionState.ACTIVATING, ExtensionState.DEACTIVATING].includes(state);
}

export class Dock {
    static giveBack(context) {
        giveBack(context.settings('dock'));
    }

    constructor(context) {
        this._context = context;
    }

    enable() {
        this._settings = this._context.settings('dock');
        this._settings.connectObject('changed::position', () => {
            this._bar?.destroy();
            this._bar = null;
            this._sync();
        }, this);
        Main.extensionManager.connectObject('extension-state-changed', (_, {uuid}) => {
            if (uuid in RIVALS)
                this._sync();
        }, this);
        this._sync();
    }

    disable() {
        Main.extensionManager.disconnectObject(this);
        this._settings?.disconnectObject(this);
        this._note?.destroy();
        this._bar?.destroy();
        this._note = this._bar = null;
        if (!this._settings)
            return;
        this._settings.reset('waiting-for');
        // the user turned this dock, or Spaces, off; the screen lock is neither
        const {extension} = this._context, settings = this._settings;
        if (!extension.getSettings().get_boolean('module-dock') || !Main.extensionManager.lookup(extension.uuid)?.enabled) {
            settings.reset('told');
            // A moment later: GNOME is in the middle of writing the same two lists and would write its older copy over ours.
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                giveBack(settings);
                return GLib.SOURCE_REMOVE;
            });
        }
        this._settings = null;
    }

    _sync() {
        const rivals = Object.keys(RIVALS).filter(isOn);
        const waited = this._settings.get_strv('waiting-for');
        if (rivals.join() !== waited.join())
            this._settings.set_strv('waiting-for', rivals);
        if (!rivals.length) {
            this._note?.destroy();
            if (waited.length) // it went while we watched; next time is news again
                this._settings.reset('told');
            this._bar ??= new Bar(this._context, this._settings);
            return;
        }
        this._bar?.destroy();
        this._bar = null;
        // switched on again by hand: that settles it, there is nothing left to give back
        if (rivals.some(id => id in switchedOff(this._settings) && Main.extensionManager.lookup(id).state === ExtensionState.ACTIVE &&
            Main.extensionManager.lookup(id).enabled))
            this._settings.reset('switched-off');
        this._tell(rivals);
    }

    // once, not at every login and unlock
    _tell(rivals) {
        if (rivals.every(id => this._settings.get_strv('told').includes(id)))
            return;
        this._settings.set_strv('told', rivals);
        this._note?.destroy();
        const source = this._note = new MessageTray.Source({title: 'Spaces', iconName: 'view-app-grid-symbolic'});
        source.connect('destroy', () => (this._note = null));
        Main.messageTray.add(source);
        const notification = new MessageTray.Notification({
            source, title: `Spaces Dock waits for ${names(rivals)}`,
            body: 'Open this to switch it off. It comes back when you turn Spaces Dock off.',
        });
        notification.addAction(`Switch off ${names(rivals)}`, () => {
            this._note = null; // GNOME clears it away itself, after this
            switchOff(this._settings, rivals);
        });
        source.addNotification(notification);
    }
}
