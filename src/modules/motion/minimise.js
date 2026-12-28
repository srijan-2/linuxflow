// SPDX-License-Identifier: GPL-2.0-or-later
// Minimise and restore: the window goes to its dock icon, or to the workspace name in the panel, and leaves a
// lume there as the last thing to be seen.
import Clutter from 'gi://Clutter';
import Mtk from 'gi://Mtk';
import St from 'gi://St';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {TIME} from '../../ui/motion.js';
import {clamp} from './path.js';
import {drawWindow, EFFECT} from './ribbon.js';
import {beforeDone, guarded, Handover, replaceHandler, TYPES} from './wm.js';

const LUME = {length: 24, width: 3};
const THREAD = 8; // px, what the ribbon narrows to on its way into the lume
const AWAY = 300, BACK = 260; // ms

export class Minimise {
    constructor(context, settings) {
        this._context = context;
        this._settings = settings;
        this._undo = [];
        this._running = new Map(); // window actor -> what is drawn for it
        this._fading = new Set();
        this._handover = new Handover();
    }

    enable() {
        this._injections = new InjectionManager();
        beforeDone(this._injections, ['_minimizing'], '_minimizeWindowDone', actor => this._stop(actor));
        beforeDone(this._injections, ['_unminimizing'], '_unminimizeWindowDone', actor => this._stop(actor));
        // GNOME ends every other kind of effect here and forgets this one
        global.window_manager.connectObject('kill-window-effects',
            (shellwm, actor) => Main.wm._unminimizeWindowDone(shellwm, actor), this);
        this._undo.push(
            replaceHandler('minimize', (shellwm, actor) => this._minimise(shellwm, actor)),
            replaceHandler('unminimize', (shellwm, actor) => this._restore(shellwm, actor)));
    }

    disable() {
        global.window_manager.disconnectObject(this);
        this._undo.splice(0).forEach(undo => undo());
        for (const actor of [...this._running.keys()]) {
            Main.wm._minimizeWindowDone(global.window_manager, actor);
            Main.wm._unminimizeWindowDone(global.window_manager, actor);
        }
        this._injections?.clear();
        this._injections = null;
        this._fading.forEach(lume => lume.destroy());
    }

    _minimise(shellwm, actor) {
        if (!Main.wm._shouldAnimateActor(actor, TYPES)) {
            shellwm.completed_minimize(actor);
            return;
        }
        Main.wm._minimizing.add(actor);
        guarded(done => this._start(actor, this._handover.take(actor) ?? 0, 1, done),
            () => Main.wm._minimizeWindowDone(shellwm, actor));
    }

    _restore(shellwm, actor) {
        if (!Main.wm._shouldAnimateActor(actor, TYPES)) {
            shellwm.completed_unminimize(actor);
            return;
        }
        Main.wm._unminimizing.add(actor);
        guarded(done => this._start(actor, this._handover.take(actor) ?? 1, 0, done),
            () => Main.wm._unminimizeWindowDone(shellwm, actor));
    }

    _start(actor, from, to, done) {
        const {x, y, side} = this._target(actor.meta_window);
        const upright = side === 'top' || side === 'bottom';
        // the window itself is only made invisible; what moves is a picture of it
        const picture = drawWindow(actor, actor.meta_window.get_buffer_rect(), {x, y}, {
            style: this._settings.get_string('minimise'),
            side,
            end: THREAD,
            accent: this._context.theme.tokens.accent,
        });
        const effect = picture.get_effect(EFFECT);
        const [width, height] = upright ? [LUME.length, LUME.width] : [LUME.width, LUME.length];
        const lume = new St.Widget({
            style_class: 'sp-lume', width, height,
            x: Math.round(side === 'right' ? x - width : side === 'left' ? x : x - width / 2),
            y: Math.round(side === 'bottom' ? y - height : side === 'top' ? y : y - height / 2),
        });
        lume.set_pivot_point(0.5, 0.5);
        Main.uiGroup.add_child(lume);
        global.window_group.insert_child_above(picture, actor);
        this._running.set(actor, {picture, lume});

        effect.connect('notify::progress', () => (lume.opacity = 255 * clamp((effect.progress - 0.6) * 5)));
        effect.progress = from;
        actor.show();
        actor.opacity = 0;
        picture.ease_property(`@effects.${EFFECT}.progress`, to, {
            duration: (to ? AWAY : BACK) * Math.abs(to - from),
            mode: Clutter.AnimationMode.LINEAR, // the shapes have their own pace
            onStopped: done,
        });
    }

    // the light fades after the window has gone
    _stop(actor) {
        const {picture, lume} = this._running.get(actor) ?? {};
        this._running.delete(actor);
        if (!picture)
            return;
        this._handover.leave(actor, picture.get_effect(EFFECT).progress);
        picture.destroy();
        this._fading.add(lume);
        lume.connect('destroy', () => this._fading.delete(lume));
        lume.ease({
            opacity: 0, scale_x: 0.3, duration: TIME.normal, mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => lume.destroy(),
        });
    }

    // Where a window belongs when minimised: {x, y} on the stage and the screen edge it is at.
    _target(window) {
        let [known, rect] = window.get_icon_geometry(); // set by docks
        if (!known || rect.width < 1 || rect.height < 1) {
            const [x, y] = this._context.indicator.get_transformed_position();
            const [width, height] = this._context.indicator.get_transformed_size();
            rect = {x, y, width, height};
        }
        const [x, y] = [rect.x + rect.width / 2, rect.y + rect.height / 2];
        const index = global.display.get_monitor_index_for_rect(new Mtk.Rectangle({x, y, width: 1, height: 1}));
        const monitor = Main.layoutManager.monitors[index] ?? Main.layoutManager.primaryMonitor;
        const distance = {
            top: y - monitor.y,
            bottom: monitor.y + monitor.height - y,
            left: x - monitor.x,
            right: monitor.x + monitor.width - x,
        };
        // the first of equals, so a corner of the top panel is the top
        const side = Object.keys(distance).reduce((a, b) => distance[b] < distance[a] ? b : a);
        // panels and docks lie above windows: aim at the edge of the icon that faces the window
        return {
            side,
            x: side === 'left' ? rect.x + rect.width : side === 'right' ? rect.x : x,
            y: side === 'top' ? rect.y + rect.height : side === 'bottom' ? rect.y : y,
        };
    }
}
