// SPDX-License-Identifier: GPL-2.0-or-later
// Show desktop: the windows step aside, each towards the nearest edge, and come back the same way.
// Mutter hides and shows them at once, so what moves on the way out are copies.
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, reduced, TIME} from '../../ui/motion.js';

const STEP = 160; // px

export class ShowDesktop {
    constructor() {
        this._copies = new Map(); // window actor -> copy on its way out
        this._returning = new Set();
    }

    enable() {
        global.workspace_manager.connectObject('showing-desktop-changed', () => this._changed(), this);
        // GNOME's own effects take over from ours
        global.window_manager.connectObject('kill-window-effects', (_, actor) => this._settle(actor), this);
    }

    disable() {
        global.workspace_manager.disconnectObject(this);
        global.window_manager.disconnectObject(this);
        this._clear();
    }

    _clear() {
        this._copies.forEach(copy => copy.destroy());
        this._returning.forEach(actor => this._settle(actor));
    }

    _changed() {
        const workspace = global.workspace_manager.get_active_workspace();
        const actors = global.get_window_actors().filter(({metaWindow: window}) =>
            !window.minimized && window.located_on_workspace(workspace) && !window.is_override_redirect());
        // the signal comes before Mutter hides them, and after it has shown them again
        const leaving = actors.filter(actor => actor.visible && !actor.meta_window.showing_on_its_workspace());
        if (reduced() || Main.overview.visible)
            this._clear();
        else if (leaving.length)
            leaving.forEach(actor => this._leave(actor));
        else
            actors.filter(actor => this._copies.has(actor) || !actor.visible).forEach(actor => this._return(actor));
    }

    _leave(actor) {
        const copy = new Clutter.Clone({source: actor, x: actor.x, y: actor.y});
        global.window_group.insert_child_above(copy, actor);
        copy.set({translation_x: actor.translation_x, translation_y: actor.translation_y, opacity: actor.opacity});
        this._settle(actor);
        this._copies.set(actor, copy);
        copy.connect('destroy', () => this._copies.delete(actor));
        actor.connectObject('destroy', () => copy.destroy(), copy);
        copy.ease({
            ...aside(actor), opacity: 0, duration: TIME.normal, mode: CURVE.leave,
            onStopped: () => copy.destroy(),
        });
    }

    _return(actor) {
        const copy = this._copies.get(actor);
        const {translation_x, translation_y, opacity} = copy ?? {...aside(actor), opacity: 0};
        copy?.destroy();
        actor.set({translation_x, translation_y, opacity});
        this._returning.add(actor);
        actor.connectObject('destroy', () => this._returning.delete(actor), this);
        // hidden until Mutter's next look at it; an animation on a hidden actor would be skipped
        actor.show();
        actor.ease({
            translation_x: 0, translation_y: 0, opacity: 255, duration: TIME.slow, mode: CURVE.enter,
            onStopped: () => this._settle(actor),
        });
    }

    _settle(actor) {
        if (!this._returning.delete(actor))
            return;
        actor.disconnectObject(this);
        actor.remove_all_transitions();
        actor.set({translation_x: 0, translation_y: 0, opacity: 255});
    }
}

// a step towards the nearest edge of its monitor
function aside(actor) {
    const window = actor.meta_window;
    const frame = window.get_frame_rect();
    const monitor = Main.layoutManager.monitors[window.get_monitor()] ?? Main.layoutManager.primaryMonitor;
    const [x, y] = [frame.x + frame.width / 2, frame.y + frame.height / 2];
    const [, translation_x, translation_y] = [
        [x - monitor.x, -STEP, 0],
        [monitor.x + monitor.width - x, STEP, 0],
        [y - monitor.y, 0, -STEP],
        [monitor.y + monitor.height - y, 0, STEP],
    ].reduce((a, b) => b[0] < a[0] ? b : a);
    return {translation_x, translation_y};
}
