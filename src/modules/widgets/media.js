// SPDX-License-Identifier: GPL-2.0-or-later
// Media (J1): what is playing, with previous, play/pause and next. The rows are Control's own (control/media.js), so
// text from a player is plain text and artwork comes from files only. No timer: players tell us when something changes.
import St from 'gi://St';

import {Players} from '../control/media.js';
import {Card} from './card.js';

export class Media extends Card {
    constructor(size) {
        super('media', size);
        this._none = new St.Label({text: 'No player is running', style_class: 'sp-soft', y_expand: true});
        this.actor.add_child(this._none);
        this._players = new Players(this.actor, () => {
            const rows = this._players.shown;
            this._none.visible = !rows.length;
            rows.forEach(row => row.stack(rows.length === 1)); // two players only fit side by side with their buttons
        });
        this._players.enable();
    }

    destroy() {
        this._players.disable();
        super.destroy();
    }
}
