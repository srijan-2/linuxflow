// SPDX-License-Identifier: GPL-2.0-or-later
// Windows glide to their new place. Mutter animates only what it does by itself (maximising), not a window that is
// moved and resized. A window gets its new place and size in one step, once its app has drawn it, so the glide starts
// then: from where the window was seen last, a picture of the old content fading over the new one.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {CURVE, reduced, TIME} from '../../ui/motion.js';

const PATIENCE = 1500; // ms; an app that takes longer to answer just jumps
const REST = {scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0};

// where the frame of a window is on screen, half way through an animation too
function seen(actor, frame, buffer) {
    return {
        x: buffer.x + actor.translation_x + (frame.x - buffer.x) * actor.scale_x,
        y: buffer.y + actor.translation_y + (frame.y - buffer.y) * actor.scale_y,
        width: frame.width * actor.scale_x, height: frame.height * actor.scale_y,
    };
}

export class Glide {
    constructor() {
        this._waiting = new Map(); // window -> {frame, buffer, from, picture, timer}
        this._flying = new Map(); // window -> {picture}
    }

    enable() {
        // comes before every effect of GNOME's (minimising, maximising, closing), which start from an actor at rest
        global.window_manager.connectObject('kill-window-effects', (_, actor) => this.end(actor.meta_window), this);
    }

    disable() {
        global.window_manager.disconnectObject(this);
        [...this._waiting.keys(), ...this._flying.keys()].forEach(window => this.end(window));
    }

    // Call right before the window is told to go somewhere. from: where it should seem to come from, if not from
    // where it is.
    expect(window, from = null) {
        this._forget(window);
        const actor = window.get_compositor_private();
        // coming out of maximised, GNOME (or Motion) animates already, to wherever the window ends up
        if (reduced() || !actor || !actor.mapped && !from || actor.__animationInfo)
            return;
        const frame = window.get_frame_rect();
        const wait = {
            frame, buffer: window.get_buffer_rect(), from,
            picture: actor.mapped && !from ? this._picture(actor, frame) : null,
            timer: GLib.timeout_add(GLib.PRIORITY_DEFAULT, PATIENCE, () => {
                wait.timer = 0;
                this._forget(window);
                return GLib.SOURCE_REMOVE;
            }),
        };
        this._waiting.set(window, wait);
        const go = () => this._fly(window, wait);
        window.connectObject('position-changed', go, 'size-changed', go, wait);
    }

    // stops wherever it is and puts the window in its place
    end(window) {
        this._forget(window);
        if (this._land(window)) {
            const actor = window.get_compositor_private();
            Object.keys(REST).forEach(name => actor?.remove_transition(name.replace('_', '-')));
            actor?.set(REST);
        }
    }

    _forget(window) {
        const wait = this._waiting.get(window);
        if (!wait)
            return;
        this._waiting.delete(window);
        window.disconnectObject(wait);
        wait.picture?.destroy();
        if (wait.timer)
            GLib.source_remove(wait.timer);
    }

    _land(window) {
        const flight = this._flying.get(window);
        this._flying.delete(window);
        flight?.picture?.destroy();
        return !!flight;
    }

    _picture(actor, frame) {
        const content = actor.paint_to_content(frame);
        return content && new St.Widget({content, width: frame.width, height: frame.height});
    }

    _fly(window, wait) {
        const {picture} = wait;
        wait.picture = null; // it is in use now
        this._forget(window);
        const actor = window.get_compositor_private();
        if (!actor) {
            picture?.destroy();
            return;
        }
        const from = wait.from ?? seen(actor, wait.frame, wait.buffer);
        this._land(window);
        const to = window.get_frame_rect();
        const buffer = window.get_buffer_rect();
        const params = {duration: TIME.slow, mode: CURVE.move};
        const [scaleX, scaleY] = [from.width / to.width, from.height / to.height];

        const flight = {picture};
        this._flying.set(window, flight);
        if (picture) {
            global.window_group.insert_child_above(picture, actor);
            const old = wait.frame;
            picture.set({x: from.x, y: from.y, scale_x: from.width / old.width, scale_y: from.height / old.height});
            picture.ease({x: to.x, y: to.y, scale_x: to.width / old.width, scale_y: to.height / old.height, ...params});
            picture.ease({opacity: 0, duration: TIME.quick, mode: Clutter.AnimationMode.LINEAR}); // or both are read at once
        }
        // the frame starts exactly where the picture is; the shadow around it is part of the actor
        actor.set_pivot_point(0, 0);
        actor.set({
            scale_x: scaleX, scale_y: scaleY,
            translation_x: from.x - to.x + (to.x - buffer.x) * (1 - scaleX),
            translation_y: from.y - to.y + (to.y - buffer.y) * (1 - scaleY),
        });
        actor.ease({...REST, ...params, onStopped: () => {
            if (this._flying.get(window) === flight)
                this._land(window);
        }});
    }
}
