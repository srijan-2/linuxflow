// SPDX-License-Identifier: GPL-2.0-or-later
// After a window was tiled: the others, in the space that is still free, to pick one for it.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';
import {arrange} from '../flow/logic.js';
import {freeArea, toRect} from './geometry.js';
import {caption, preview, titleOf} from './preview.js';

const PADDING = 8, GAP = 12, MARGIN = 16, MIN_WIDTH = 120, MAX_SCALE = 0.5;

export class Chooser {
    constructor(tiles, theme) {
        this._tiles = tiles;
        this._theme = theme;
    }

    get open() {
        return !!this._grab;
    }

    // Offers windows for what is free beside this one. A moment later, because a drag that is just ending
    // still has the pointer.
    offer(window) {
        this._cancel();
        this._soon = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._soon = 0;
            this._offer(window);
            return GLib.SOURCE_REMOVE;
        });
    }

    // the free space may have changed: a window that cannot get as small as its tile takes more, a moment later
    refresh() {
        if (this.open && `${this._free(this._window)}` !== `${this._edges}`)
            this.offer(this._window);
    }

    destroy() {
        this._cancel();
        this._release();
        this._actor?.destroy();
        this._leaving?.destroy();
        this._actor = null;
    }

    close() {
        this._cancel();
        if (!this._grab)
            return;
        this._release();
        const actor = this._actor;
        this._actor = null; // the next one may open while this one still fades
        this._leaving?.destroy();
        this._leaving = actor;
        Shell.util_set_hidden_from_pick(actor, true);
        actor.connect('destroy', () => {
            if (this._leaving === actor)
                this._leaving = null;
        });
        actor.ease({opacity: 0, duration: TIME.quick, mode: CURVE.leave, onComplete: () => actor.destroy()});
    }

    _cancel() {
        if (this._soon)
            GLib.source_remove(this._soon);
        this._soon = 0;
    }

    _release() {
        if (this._grab)
            Main.popModal(this._grab);
        this._grab = null;
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        this._watched?.forEach(w => w.disconnectObject(this));
        this._watched = null;
    }

    _free(window) {
        return freeArea(this._tiles.edges(this._tiles.beside(window)));
    }

    _offer(window) {
        this.close();
        if (!this._tiles.isShown(window) || Main.actionMode !== Shell.ActionMode.NORMAL)
            return;
        const beside = this._tiles.beside(window);
        const edges = this._free(window);
        const windows = global.display.get_tab_list(Meta.TabList.NORMAL, global.workspace_manager.get_active_workspace())
            .filter(w => !beside.includes(w) && this._tiles.canTile(w) && w.get_compositor_private() && w.get_frame_rect().width);
        if (!edges || !windows.length)
            return;
        this._window = window;
        this._edges = edges;
        try {
            if (this._build(window, edges, windows))
                this._grab = Main.pushModal(this._actor, {actionMode: Shell.ActionMode.POPUP});
        } finally {
            if (!this._grab) { // or it would lie over everything, with nobody to take it away
                this._actor?.destroy();
                this._actor = null;
            }
        }
        if (!this._grab)
            return;
        if (!(this._grab.get_seat_state() & Clutter.GrabState.KEYBOARD)) { // somebody else has it
            this.close();
            return;
        }
        this._cards[0].grab_key_focus();
        const close = () => this.close();
        Main.overview.connectObject('showing', close, this);
        Main.layoutManager.connectObject('monitors-changed', close, this);
        global.workspace_manager.connectObject('active-workspace-changed', close, this);
        this._watched = [window, ...windows];
        this._watched.forEach(w => w.connectObject('unmanaged', close, this));
        this._panel.ease({opacity: 255, scale_x: 1, scale_y: 1, duration: TIME.normal, mode: CURVE.enter});
    }

    // false: there is no room for them
    _build(window, edges, windows) {
        const {scaleFactor: k} = St.ThemeContext.get_for_stage(global.stage);
        const {monitor} = this._tiles.get(window);
        const rect = toRect(edges, this._tiles.area(window), this._tiles.gap);
        this._actor = new St.Widget({reactive: true});
        this._actor.add_constraint(new Clutter.BindConstraint({source: global.stage, coordinate: Clutter.BindCoordinate.ALL}));
        this._panel = new St.Widget({
            style_class: 'sp-surface', reactive: true, opacity: 0, scale_x: 0.97, scale_y: 0.97, ...rect,
            accessible_role: Atk.Role.LIST, accessible_name: 'Windows for the free space',
        });
        this._panel.set_pivot_point(0.5, 0.5);
        this._actor.add_child(this._panel);
        Main.layoutManager.uiGroup.insert_child_above(this._actor, global.window_group);
        this._theme.backdrop(this._panel);

        const header = new St.BoxLayout({vertical: true, x: MARGIN * k, y: MARGIN * k, width: rect.width - 2 * MARGIN * k});
        header.add_child(new St.Label({style_class: 'sp-title', text: 'Place another window here'}));
        header.add_child(new St.Label({style_class: 'sp-small', text: 'Esc leaves the space empty'}));
        this._panel.add_child(header);

        const top = MARGIN * k + header.get_preferred_height(-1)[1] + MARGIN * k;
        const probe = caption(windows[0], -1);
        this._panel.add_child(probe); // styles are known only on the stage
        const below = probe.get_preferred_height(-1)[1];
        probe.destroy();
        const sizes = windows.map(w => w.get_frame_rect());
        const places = arrange(sizes, {
            x: MARGIN * k, y: top, width: rect.width - 2 * MARGIN * k, height: rect.height - top - MARGIN * k,
        }, {gap: GAP * k, padding: PADDING * k, caption: below, minWidth: MIN_WIDTH * k, maxScale: MAX_SCALE});
        if (!places.length)
            return false;
        this._cards = windows.map((w, i) => {
            const place = places[i];
            const width = Math.max(place.width, MIN_WIDTH * k);
            const picture = preview(w, place.width, place.height);
            const box = new St.BoxLayout({vertical: true, x_expand: true, y_expand: true});
            const middle = new St.Bin({child: picture, width, height: place.height});
            box.add_child(middle);
            box.add_child(caption(w, width));
            const card = new St.Button({
                style_class: 'sp-button sp-tiling-card', child: box, can_focus: true, accessible_name: titleOf(w),
                x: Math.round(place.x + (place.width - width) / 2) - PADDING * k, y: place.y - PADDING * k,
                width: width + 2 * PADDING * k, height: place.height + below + 2 * PADDING * k,
            });
            card.connect('clicked', () => this._pick(w, edges, monitor, picture));
            this._panel.add_child(card);
            return card;
        });

        global.focus_manager.add_group(this._panel); // Tab and the arrow keys
        this._actor.connect('button-press-event', (_, event) => {
            if (global.stage.get_event_actor(event) === this._actor)
                this.close();
            return Clutter.EVENT_STOP;
        });
        this._actor.connect('touch-event', (_, event) => {
            if (event.type() === Clutter.EventType.TOUCH_BEGIN && global.stage.get_event_actor(event) === this._actor)
                this.close();
            return Clutter.EVENT_STOP;
        });
        this._actor.connect('key-press-event', (_, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this.close();
            return Clutter.EVENT_STOP;
        });
        return true;
    }

    _pick(window, edges, monitor, picture) {
        const [x, y] = picture.get_transformed_position();
        const [width, height] = picture.get_transformed_size();
        this.close();
        if (this._tiles.tile(window, edges, {monitor, from: {x, y, width, height}})) {
            Main.activateWindow(window);
            this.offer(window); // for the rest, if there is some
        }
    }
}
