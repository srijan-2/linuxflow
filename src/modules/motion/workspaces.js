// SPDX-License-Identifier: GPL-2.0-or-later
// Switching workspaces: the one in the middle is closest, the others lie further back in the dark. GNOME's own
// switcher moves them, by keyboard or finger; this only adds depth from where each one is, so it cannot get out of
// step with a gesture.
// Also the pace of the overview and of its workspace strip.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ThumbnailsBox, WorkspaceThumbnail} from 'resource:///org/gnome/shell/ui/workspaceThumbnail.js';
import {WorkspaceAnimationController} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

import {CURVE, TIME} from '../../ui/motion.js';
import {tokens} from '../../ui/tokens.js';
import {interpolate} from './path.js';
import {retime} from './retime.js';

const EFFECT = 'spaces-depth';

// rounded edges with a hairline of light, and shade
const Pane = GObject.registerClass(
class SpacesPane extends Shell.GLSLEffect {
    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, `
            uniform vec2 size;
            uniform float radius;
            uniform float shade;`, `
            vec2 corner = abs(cogl_tex_coord_in[0].xy * size - size / 2.0) - size / 2.0 + radius;
            float outside = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - radius;
            float edge = smoothstep(-2.0, -0.5, outside) * min(radius / 26.0, 1.0);
            cogl_color_out.rgb = cogl_color_out.rgb * shade + edge * 0.16;
            cogl_color_out *= clamp(0.5 - outside, 0.0, 1.0);`, false);
    }

    // away: 0 in front, 1 one workspace further
    place(away, width, height) {
        this._size ??= this.get_uniform_location('size');
        this._radius ??= this.get_uniform_location('radius');
        this._shade ??= this.get_uniform_location('shade');
        this.set_uniform_float(this._size, 2, [width, height]);
        this.set_uniform_float(this._radius, 1, [Math.min(away * 8, 1) * 26]);
        this.set_uniform_float(this._shade, 1, [1 - 0.5 * away]);
        this.queue_repaint();
    }
});

export class WorkspaceSwitch {
    enable() {
        this._ground = tokens({dark: true, opacity: 1}).solid; // dark in a light theme too: a pale flash hurts
        const self = this;
        this._groups = new Set();
        this._injections = new InjectionManager();
        const proto = WorkspaceAnimationController.prototype;
        this._injections.overrideMethod(proto, '_prepareWorkspaceSwitch', original => function (...args) {
            const running = this._switchData;
            original.call(this, ...args);
            if (this._switchData !== running)
                this._switchData.monitors.forEach(group => self._decorate(group));
        });
        // A second switch ends the first and starts in the same call: go on from where the first one was.
        this._injections.overrideMethod(proto, 'cancelSwitchAnimation', original => function () {
            const monitors = this._switchData?.gestureActivated === false ? this._switchData.monitors : [];
            self._left = {
                time: GLib.get_monotonic_time(),
                places: new Map(monitors.map(group => [group.index, position(group)])),
            };
            original.call(this);
        });
        this._injections.overrideMethod(proto, 'animateSwitch', original => function (...args) {
            const left = self._left;
            self._left = null;
            self._places = left && GLib.get_monotonic_time() - left.time < 50000 ? left.places : new Map();
            if (self._places.size)
                this._prepareWorkspaceSwitch(); // all of them, not just the two: the third is still in view
            self._switching = true;
            original.call(this, ...args);
            self._switching = false;
        });

        const controls = Main.overview._overview.controls;
        this._retimed = [
            // a click or key; after a gesture the time comes from the finger's speed
            retime(controls._stateAdjustment, 'ease', params =>
                params.mode === Clutter.AnimationMode.EASE_OUT_QUAD ? {duration: TIME.slow, mode: CURVE.enter} : {}),
            retime(WorkspaceThumbnail.prototype, 'ease_property', (params, name, target) =>
                ({duration: TIME.normal, mode: name === 'slide-position' && target ? CURVE.leave : CURVE.enter})),
            retime(ThumbnailsBox.prototype, 'ease_property', (params, name) =>
                name === 'scale' ? {mode: CURVE.enter} : {}),
        ];
    }

    disable() {
        this._retimed?.forEach(undo => undo());
        this._retimed = null;
        this._injections?.clear();
        this._injections = null;
        this._groups?.forEach(group => this._undecorate(group));
        this._groups = this._left = this._places = null;
    }

    _decorate(group) {
        this._groups.add(group);
        group.style = `background-color: ${this._ground};`;
        group.connectObject(
            'notify::progress', () => this._update(group),
            'destroy', () => this._groups.delete(group), this);
        for (const workspace of group._workspaceGroups) {
            workspace.add_effect_with_name(EFFECT, new Pane({enabled: false}));
        }
        const ease = group.ease_property;
        group.ease_property = (name, target, params) => {
            if (this._switching) {
                Object.assign(params, {duration: TIME.slow, mode: CURVE.move});
                if (this._places.has(group.index))
                    group.progress = progressAt(group, this._places.get(group.index));
            }
            ease.call(group, name, target, params);
        };
        this._update(group);
    }

    _undecorate(group) {
        group.disconnectObject(this);
        delete group.ease_property;
        group.style = null;
        for (const workspace of group._workspaceGroups) {
            workspace.remove_effect_by_name(EFFECT);
            workspace.set_scale(1, 1);
        }
    }

    _update(group) {
        const points = group.getSnapPoints();
        group._workspaceGroups.forEach((workspace, i) => {
            const away = Math.min(Math.abs(group.progress - points[i]), 1);
            const effect = workspace.get_effect(EFFECT);
            // it shrinks towards the edge it shares with the one in front, which stays exactly at the finger
            const side = Math.sign(points[i] - group.progress) * (rightToLeft(group) ? -1 : 1);
            const pivot = (1 - side) / 2;
            workspace.set_pivot_point(...vertical() ? [0.5, pivot] : [pivot, 0.5]);
            const scale = 1 - 0.12 * away * (2 - away);
            workspace.set_scale(scale, scale);
            effect.enabled = away > 0.001 && away < 1; // no cost at rest or out of sight
            if (effect.enabled)
                effect.place(away, workspace.width, workspace.height);
        });
    }
}

const vertical = () => global.workspace_manager.layout_rows === -1;
const rightToLeft = group => !vertical() && group.get_text_direction() === Clutter.TextDirection.RTL;

// Where a group is, as a workspace number: 1.5 is half way between the second and the third.
function position(group) {
    const points = group.getSnapPoints();
    const numbers = group._workspaceGroups.map(g => g.workspace.index());
    return interpolate(group.progress, points, numbers);
}

function progressAt(group, place) {
    return interpolate(place, group._workspaceGroups.map(g => g.workspace.index()), group.getSnapPoints());
}
