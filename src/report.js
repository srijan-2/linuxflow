// SPDX-License-Identifier: GPL-2.0-or-later
// Restore progress and outcome, in a corner box that never takes the focus. Ctrl+Alt+Tab reaches its buttons.
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from './ui/motion.js';
import {SPACE} from './ui/tokens.js';

const STATES = { // icon, words when there is no detail
    waiting: ['content-loading-symbolic', 'waiting for its window'],
    exact: ['object-select-symbolic', 'restored'],
    partial: ['dialog-warning-symbolic', 'partly restored'],
    failed: ['window-close-symbolic', 'not restored'],
    stopped: ['media-playback-stop-symbolic', 'stopped'],
};

export class Report {
    constructor() {
        this._box = null;
    }

    destroy() {
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        global.display.disconnectObject(this);
        this._box?.destroy();
        this._box = this._entries = this._rows = null;
    }

    show(session) {
        if (!this._box)
            this._build();
        const {entries, running, name, parked} = session;
        const count = status => entries.filter(e => e.status === status).length;
        const done = entries.length - count('waiting');
        this._title.text = running ? `Restoring “${name}”` : `“${name}”`;
        this._summary.text = running ? `${done} of ${entries.length} windows`
            : `${count('exact')} of ${entries.length} windows restored`;
        this._lume.visible = running;
        this._lume.ease({scale_x: entries.length ? done / entries.length : 1, duration: TIME.normal, mode: CURVE.move});
        this._button.label = running ? 'Stop' : 'Dismiss';
        this._action = running ? () => session.stop() : () => this.destroy();
        this._retry.visible = !running && count('exact') < entries.length;
        this._onRetry = () => session.retry();
        if (entries !== this._entries) {
            this._list.destroy_all_children();
            this._rows = entries.map(entry => row(this._list, entry));
            this._entries = entries;
        }
        this._rows.forEach(update => update());
        this._parked.visible = !!parked;
        this._parked.text = parked
            ? `${parked.windows} other ${parked.windows === 1 ? 'window' : 'windows'} moved to “${parked.workspace}”` : '';
        this._place();
    }

    _build() {
        this._box = new St.BoxLayout({style_class: 'spaces-restore sp-surface', vertical: true});
        const header = new St.BoxLayout({style: `spacing: ${SPACE.s}px;`});
        const text = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._title = new St.Label({style_class: 'sp-title'});
        this._summary = new St.Label({style_class: 'sp-small'});
        text.add_child(this._title);
        text.add_child(this._summary);
        header.add_child(text);
        const button = (label, run) => {
            const result = new St.Button({label, style_class: 'sp-button', can_focus: true, y_align: Clutter.ActorAlign.CENTER});
            result.connect('clicked', run);
            header.add_child(result);
            return result;
        };
        this._retry = button('Retry', () => this._onRetry());
        this._button = button('', () => this._action());

        this._lume = new St.Widget({style_class: 'sp-lume', style: 'height: 3px;', x_expand: true, scale_x: 0});
        this._list = new St.BoxLayout({vertical: true});
        const scroll = new St.ScrollView({child: this._list, hscrollbar_policy: St.PolicyType.NEVER});
        this._parked = wrapped('sp-small');
        const note = wrapped('sp-small', 'Documents, tabs and running commands are not reopened.');
        [header, this._lume, scroll, this._parked, note].forEach(child => this._box.add_child(child));

        Main.layoutManager.addTopChrome(this._box);
        Main.ctrlAltTabManager.addGroup(this._box, 'Restored windows', 'view-grid-symbolic');
        Main.overview.connectObject('showing', () => this._place(), 'hiding', () => this._place(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._place(), this);
        global.display.connectObject('workareas-changed', () => this._place(), this);
    }

    // Top right under the panel. In the overview bottom right and lower, clear of the workspace cards.
    _place() {
        const overview = Main.overview.visibleTarget;
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const {scaleFactor: unit} = St.ThemeContext.get_for_stage(global.stage); // CSS does this by itself
        this._box.style = `width: 25em; padding: ${SPACE.l}px; spacing: ${SPACE.s}px; ` +
            `max-height: ${Math.round(area.height * (overview ? 0.5 : 0.7) / unit)}px;`;
        const [, width] = this._box.get_preferred_width(-1);
        const [, height] = this._box.get_preferred_height(width);
        this._box.set_position(area.x + area.width - width - SPACE.m * unit,
            overview ? area.y + area.height - height - SPACE.m * unit : area.y + SPACE.m * unit);
    }
}

function wrapped(style_class, text = '') {
    const label = new St.Label({style_class, text});
    label.clutter_text.set({line_wrap: true, ellipsize: Pango.EllipsizeMode.NONE});
    return label;
}

// adds a line for the entry; returns what brings it up to date
function row(list, entry) {
    const box = new St.BoxLayout({style_class: 'sp-row'});
    const icon = new St.Icon({icon_size: 16});
    const text = new St.BoxLayout({vertical: true, x_expand: true});
    const detail = wrapped('sp-small');
    text.add_child(new St.Label({text: `${entry.app} → ${entry.workspace}`, style_class: 'sp-text'}));
    text.add_child(detail);
    box.add_child(icon);
    box.add_child(text);
    list.add_child(box);
    return () => {
        const [icon_name, words] = STATES[entry.status];
        icon.set({icon_name, style_class: entry.status === 'exact' ? 'sp-accent' : 'sp-text'});
        detail.text = entry.detail || words;
    };
}
