// SPDX-License-Identifier: GPL-2.0-or-later
// Runs only while the screen is locked (session mode "unlock-dialog"), when the main extension does not.
// It dresses GNOME's own lock screen and must never be the reason there is none: any error takes everything
// of ours away again. The password prompt is GNOME's; nothing here looks at it or listens to its keys.
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Face} from './face.js';
import {Guard} from './guard.js';

export default class SpacesLock extends Extension {
    // Returns at once: GNOME waits for this before it goes on with other extensions.
    enable() {
        this._guard?.close();
        const guard = this._guard = new Guard();
        guard.wrap(() => {
            const again = () => this.enable();
            // other screens, or another extension that puts its own clock here: from the start
            guard.connect(Main.layoutManager, 'monitors-changed', again);
            const dialog = Main.screenShield._dialog;
            // unlocked in the middle of locking it can go before GNOME turns us off, and takes the clock out of its stack
            guard.connect(dialog, 'destroy', () => guard.close());
            guard.connect(dialog._stack, 'child-added', again);
            guard.connect(dialog._stack, 'child-removed', again);
            this._face = new Face(guard, dialog, this.getSettings());
            return this._face.show();
        })();
    }

    disable() {
        this._guard?.close();
        this._guard = this._face = null;
    }
}
