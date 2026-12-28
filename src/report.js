// SPDX-License-Identifier: GPL-2.0-or-later
// Restore progress and outcome, in a corner box that never takes focus.
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MARKS = {waiting: '…', exact: '✓', partial: '!', failed: '✗', stopped: '–'};

export class Report {
    constructor() {
        this._box = null;
    }

    destroy() {
        this._box?.destroy();
        this._box = null;
    }

    show(session) {
        if (!this._box)
            this._build();
        const {entries, running} = session;
        const count = status => entries.filter(e => e.status === status).length;
        this._title.text = running
            ? `Restoring ${entries.length - count('waiting')} of ${entries.length}`
            : `Restored ${count('exact')} of ${entries.length}`;
        this._button.label = running ? 'Stop' : 'Dismiss';
        this._action = running ? () => session.stop() : () => this.destroy();
        this._list.destroy_all_children();
        for (const {app, workspace, status, detail} of entries) {
            const what = status === 'waiting' || status === 'stopped' ? status : detail;
            const label = new St.Label({text: `${MARKS[status]} ${app} → ${workspace}${what ? `: ${what}` : ''}`});
            label.clutter_text.line_wrap = true;
            this._list.add_child(label);
        }
        this._place();
    }

    _build() {
        this._box = new St.BoxLayout({style_class: 'spaces-report', vertical: true});
        const header = new St.BoxLayout();
        this._title = new St.Label({style: 'font-weight: bold;', x_expand: true});
        this._button = new St.Button({style_class: 'button', can_focus: true});
        this._button.connect('clicked', () => this._action());
        header.add_child(this._title);
        header.add_child(this._button);
        this._list = new St.BoxLayout({vertical: true});
        const scroll = new St.ScrollView({child: this._list, hscrollbar_policy: St.PolicyType.NEVER});
        this._box.add_child(header);
        this._box.add_child(scroll);
        Main.layoutManager.addTopChrome(this._box);
    }

    // top right, under the panel
    _place() {
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        this._box.style = `max-height: ${Math.round(area.height * 0.6)}px;`;
        const [, width] = this._box.get_preferred_width(-1);
        this._box.set_position(area.x + area.width - width - 12, area.y + 12);
    }
}
