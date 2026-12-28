// SPDX-License-Identifier: GPL-2.0-or-later
// Draws a picture of a window along the shapes of path.js.
//
// A shader and not Clutter.DeformEffect: that one calls JavaScript for every corner of its mesh while the frame is
// being painted. The garbage this makes can start a collection in the middle of it, during which GJS refuses all
// calls, and the Shell stands still for good (seen in tests).
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

import {resample, ribbon, shrink} from './path.js';

const STEPS = 24;
const MARGIN = 32;

const RibbonEffect = GObject.registerClass({
    Properties: {
        'progress': GObject.ParamSpec.double('progress', null, null, GObject.ParamFlags.READWRITE, 0, 1, 0),
    },
}, class SpacesRibbonEffect extends Shell.GLSLEffect {
    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, `
            uniform vec2 size;            // of the texture
            uniform vec4 rows[${STEPS}];  // part of the window, middle, half width, slope
            uniform float ways[${STEPS}]; // how far it is
            uniform vec2 span;            // first and last position along
            uniform vec4 window;          // x, y, width, height
            uniform vec3 accent;
            uniform vec2 upright;         // (1, 0), or (0, 1) if along is x
            uniform float fade;

            vec4 row(float along, out float way) {
                float at = clamp((along - span.x) / max(span.y - span.x, 0.001), 0.0, 1.0) * ${STEPS - 1}.0;
                int i = int(min(floor(at), ${STEPS - 2}.0));
                way = mix(ways[i], ways[i + 1], at - float(i));
                return mix(rows[i], rows[i + 1], at - float(i));
            }`, `
            vec2 here = cogl_tex_coord_in[0].xy * size - 1.0;
            float across = dot(here, upright.xy);
            float along = dot(here, upright.yx);

            // which row crosses this pixel, when rows slope: close in on it from both ends of the ribbon
            float way;
            vec4 r;
            vec2 between = span + vec2(-1.0, 1.0);
            vec2 off = vec2(1.0, -1.0);
            float level;
            for (int i = 0; i < 9; i++) {
                level = i < 7 ? dot(between, vec2(0.5)) : mix(between.x, between.y, off.x / max(off.x - off.y, 0.001));
                r = row(level, way);
                float miss = along - level - r.w * (across - r.y);
                if (miss > 0.0) {
                    between.x = level;
                    off.x = miss;
                } else {
                    between.y = level;
                    off.y = miss;
                }
            }
            float side = (across - r.y) / (2.0 * r.z);
            float inside = clamp(r.z - abs(across - r.y) + 0.5, 0.0, 1.0)
                * clamp(level - span.x + 0.5, 0.0, 1.0) * clamp(span.y - level + 0.5, 0.0, 1.0);

            vec2 place = side * upright.xy + (r.x - 0.5) * upright.yx + 0.5;
            // four samples, as far apart as the window is small
            vec2 step = 0.25 * window.zw * vec2(dFdx(side) + dFdy(side)) / size;
            vec2 at = (window.xy + place * window.zw + 1.0) / size;
            step = min(abs(step), vec2(0.02));
            vec4 glass = 0.25 * (texture2D(cogl_sampler0, at + step) + texture2D(cogl_sampler0, at - step)
                + texture2D(cogl_sampler0, at + step * vec2(1.0, -1.0)) + texture2D(cogl_sampler0, at + step * vec2(-1.0, 1.0)));

            // smoked glass: darker on the way, lit where it turns, and at the end it is the light itself
            glass.rgb *= mix(1.0, 0.45, smoothstep(0.0, 0.8, way)) + 0.6 * min(abs(r.w), 0.5) * side;
            float edge = smoothstep(2.0, 0.5, r.z - abs(across - r.y)) * smoothstep(0.1, 0.4, way);
            glass.rgb = mix(glass.rgb, vec3(1.0) * glass.a, 0.25 * edge);
            glass = mix(glass, vec4(accent, 1.0) * glass.a, smoothstep(0.7, 0.95, way) * (1.0 - fade)) * mix(1.0, 0.85, way);
            cogl_color_out = glass * inside * cogl_color_in * (1.0 - fade * smoothstep(0.5, 1.0, way));`, true);
    }

    // size: [width, height] of the actor. style: 'ribbon' or 'scale'. window: {x, y, width, height} and target: {x, y} in the actor's coordinates,
    // side: the screen edge the target is at, end: length of the bar it ends as, accent: [r, g, b]
    setUp({size, style, window, target, side, end, accent}) {
        const upright = side === 'top' || side === 'bottom';
        this._shape = style === 'scale' ? shrink : ribbon;
        this._box = upright
            ? {start: window.y, length: window.height, middle: window.x + window.width / 2, breadth: window.width,
                along: target.y, across: target.x}
            : {start: window.x, length: window.width, middle: window.y + window.height / 2, breadth: window.height,
                along: target.x, across: target.y};
        Object.assign(this._box, {first: side === 'top' || side === 'left', end});
        // Clutter's texture is larger than the actor, one pixel before it and two after
        this._uniform('size', 2, size.map(v => v + 3));
        this._uniform('window', 4, [window.x, window.y, window.width, window.height]);
        this._uniform('accent', 3, accent.map(v => v / 255));
        this._uniform('upright', 2, upright ? [1, 0] : [0, 1]);
        this._uniform('fade', 1, [style === 'scale' ? 1 : 0]);
    }

    _uniform(name, components, values) {
        this.set_uniform_float(this.get_uniform_location(name), components, values);
    }

    get progress() {
        return this._progress ?? 0;
    }

    set progress(value) {
        this._progress = value;
        const shape = this._shape(value, this._box);
        const rows = resample(shape, STEPS);
        this._uniform('rows', 4, rows.flatMap(r => [r.part, r.across, r.half, r.turn]));
        this._uniform('ways', 1, rows.map(r => r.way));
        this._uniform('span', 2, [shape[0].along, shape.at(-1).along]);
        this.notify('progress');
        this.queue_repaint(); // only the shader runs again, the picture of the window is kept
    }
});

// An actor showing the window actor on its way to target, {x, y} on the stage. Animate EFFECT.progress.
export const EFFECT = 'spaces-ribbon';
export function drawWindow(actor, {x, y, width, height}, target, look) {
    const left = Math.floor(Math.min(x, target.x - MARGIN)), top = Math.floor(Math.min(y, target.y - MARGIN));
    const picture = new Clutter.Actor({
        x: left, y: top,
        width: Math.ceil(Math.max(x + width, target.x + MARGIN)) - left,
        height: Math.ceil(Math.max(y + height, target.y + MARGIN)) - top,
        clip_to_allocation: true,
    });
    picture.add_child(new Clutter.Clone({source: actor, x: x - left, y: y - top}));
    const effect = new RibbonEffect();
    effect.setUp({
        ...look,
        size: [picture.width, picture.height],
        window: {x: x - left, y: y - top, width, height},
        target: {x: target.x - left, y: target.y - top},
    });
    picture.add_effect_with_name(EFFECT, effect);
    return picture;
}
