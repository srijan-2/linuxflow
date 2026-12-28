// SPDX-License-Identifier: GPL-2.0-or-later
// Windows opening, closing and changing size.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';
import {beforeDone, guarded, Handover, replaceHandler, TYPES} from './wm.js';

const REST = {scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0};

export class Windows {
    constructor() {
        this._undo = [];
        this._running = new Set();
        this._handover = new Handover();
    }

    enable() {
        this._injections = new InjectionManager();
        beforeDone(this._injections, ['_mapping'], '_mapWindowDone', actor => this._leave(actor));
        beforeDone(this._injections, ['_destroying'], '_destroyWindowDone', actor => this._running.delete(actor));
        beforeDone(this._injections, ['_resizing', '_resizePending'], '_sizeChangeWindowDone', actor => {
            this._leave(actor);
            actor.set(REST); // GNOME does this for _resizing only
        });
        global.window_manager.connectObject('size-change',
            (_, actor, change, frame, buffer) => this._resume(actor, frame, buffer), this);
        this._undo.push(
            replaceHandler('map', (shellwm, actor) => this._map(shellwm, actor)),
            replaceHandler('destroy', (shellwm, actor) => this._destroy(shellwm, actor)),
            replaceHandler('size-changed', (shellwm, actor) => this._sizeChanged(shellwm, actor)));
    }

    disable() {
        global.window_manager.disconnectObject(this);
        this._undo.splice(0).forEach(undo => undo());
        for (const actor of [...this._running]) {
            for (const kind of ['map', 'destroy', 'sizeChange'])
                Main.wm[`_${kind}WindowDone`](global.window_manager, actor);
        }
        this._injections?.clear();
        this._injections = null;
    }

    _leave(actor) {
        this._running.delete(actor);
        const {scale_x, scale_y, translation_x, translation_y, opacity, pivot_point} = actor;
        this._handover.leave(actor, {scale_x, scale_y, translation_x, translation_y, opacity, pivot_point});
    }

    // Lets GNOME do its bookkeeping (dimmed parents, window types) without its animation.
    // Returns whether there should be one.
    _bookkeeping(method, actor) {
        const animate = Main.wm._shouldAnimateActor(actor, TYPES);
        Main.wm.skipNextEffect(actor);
        Main.wm[method]({completed_map() {}, completed_destroy() {}}, actor);
        return animate;
    }

    async _map(shellwm, actor) {
        if (!this._bookkeeping('_mapWindow', actor)) {
            shellwm.completed_map(actor);
            return;
        }
        this._running.add(actor);
        Main.wm._mapping.add(actor);
        const parent = Main.wm._getAnimationWindowType(actor) === Meta.WindowType.NORMAL
            ? null : actor.meta_window.get_transient_for();
        actor.opacity = 0;
        actor.show();
        await Main.wm._waitForOverviewToHide();
        if (Main.wm._mapping.has(actor)) // not ended meanwhile
            guarded(done => this._open(actor, parent, done), () => Main.wm._mapWindowDone(shellwm, actor));
    }

    _open(actor, parent, done) {
        if (parent) {
            // out of the middle of the window it belongs to
            const [from, to] = [parent.get_frame_rect(), actor.meta_window.get_buffer_rect()];
            actor.set_pivot_point(
                (from.x + from.width / 2 - to.x) / to.width, (from.y + from.height / 2 - to.y) / to.height);
            actor.set_scale(0.8, 0.8);
        } else {
            actor.set_pivot_point(0.5, 0.5);
            actor.set_scale(0.92, 0.92);
            actor.translation_y = 24;
        }
        actor.ease({opacity: 255, duration: TIME.quick, mode: Clutter.AnimationMode.LINEAR});
        actor.ease({
            scale_x: 1, scale_y: 1, translation_y: 0,
            duration: parent ? TIME.normal : TIME.slow,
            mode: CURVE.move,
            onStopped: done,
        });
    }

    _destroy(shellwm, actor) {
        const window = actor.meta_window;
        const look = this._handover.take(actor);
        if (!this._bookkeeping('_destroyWindow', actor)) {
            shellwm.completed_destroy(actor);
            return;
        }
        this._running.add(actor);
        Main.wm._destroying.add(actor);
        guarded(done => {
            if (window.is_attached_dialog()) {
                // GNOME's rule: a dialog attached to a window goes with it; undone in _destroyWindowDone
                window.get_transient_for().connectObject('unmanaged', () => {
                    actor.remove_all_transitions();
                    done();
                }, actor);
            }
            actor.set_pivot_point(0.5, 0.5);
            if (look) // closed while opening or changing size
                actor.set(look);
            actor.ease({
                opacity: 0, scale_x: 0.94 * actor.scale_x, scale_y: 0.94 * actor.scale_y,
                duration: TIME.quick,
                mode: CURVE.leave,
                onStopped: done,
            });
        }, () => Main.wm._destroyWindowDone(shellwm, actor));
    }

    // A size change took over from another one: until the window has its new size, hold it where the first one left it.
    _resume(actor, frame, buffer) {
        const look = this._handover.take(actor);
        if (!look || !Main.wm._resizePending.has(actor))
            return;
        const {scale_x, scale_y, translation_x, translation_y} = look;
        actor.set({scale_x, scale_y, translation_x, translation_y});
        this._running.add(actor);
        actor.__animationInfo.spacesFrom = {
            x: buffer.x + translation_x + (frame.x - buffer.x) * scale_x,
            y: buffer.y + translation_y + (frame.y - buffer.y) * scale_y,
            width: frame.width * scale_x,
            height: frame.height * scale_y,
        };
    }

    // GNOME has taken a picture of the window at its old size (_prepareAnimationInfo) and held the window back.
    // Now it has the new size: both go from the old place to the new one as one, the picture fading.
    _sizeChanged(shellwm, actor) {
        const info = actor.__animationInfo;
        if (!info || Main.wm._resizing.has(actor))
            return;
        Main.wm._resizePending.delete(actor);
        Main.wm._resizing.add(actor);
        this._running.add(actor);
        guarded(done => this._resize(actor, info, done), () => Main.wm._sizeChangeWindowDone(shellwm, actor));
    }

    _resize(actor, info, done) {
        const to = actor.meta_window.get_frame_rect();
        const buffer = actor.meta_window.get_buffer_rect();
        const from = info.spacesFrom ?? info.oldRect;
        const [scaleX, scaleY] = [from.width / to.width, from.height / to.height];
        const params = {duration: TIME.slow, mode: CURVE.move};

        const picture = info.clone;
        global.window_group.insert_child_above(picture, actor); // below the panel, unlike GNOME
        picture.set_position(from.x, from.y);
        picture.set_scale(from.width / info.oldRect.width, from.height / info.oldRect.height);
        picture.ease({
            x: to.x, y: to.y, scale_x: to.width / info.oldRect.width, scale_y: to.height / info.oldRect.height,
            ...params,
        });
        picture.ease({opacity: 0, duration: TIME.quick, mode: Clutter.AnimationMode.LINEAR}); // or both are read at once

        // the frame, without the shadow around it, starts exactly where the picture is
        actor.set_scale(scaleX, scaleY);
        actor.translation_x = from.x - to.x + (to.x - buffer.x) * (1 - scaleX);
        actor.translation_y = from.y - to.y + (to.y - buffer.y) * (1 - scaleY);
        actor.ease({
            scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0, ...params,
            onStopped: done,
        });
        if (!actor.__animationInfo) // animations are off, all done
            return;
        actor.thaw(); // only now, or the old content would be seen at the new scale
        info.frozen = false;
    }
}
