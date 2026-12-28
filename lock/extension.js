// SPDX-License-Identifier: GPL-2.0-or-later
// Runs only while the screen is locked (session mode "unlock-dialog"), when the main extension does not.
// It dresses GNOME's own lock screen and must never be the reason there is none: any error takes everything
// of ours away again. The password prompt is GNOME's; nothing here looks at it or listens to its keys.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export default class SpacesLock extends Extension {
    enable() {
        try {
            this._dialog = Main.screenShield?._dialog;
        } catch (e) {
            console.error(`Spaces Lock: left GNOME's lock screen as it is: ${e.message}`);
            this.disable();
        }
    }

    disable() {
        this._dialog = null;
    }
}
