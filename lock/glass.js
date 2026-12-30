// SPDX-License-Identifier: GPL-2.0-or-later
// Glass on the lock screen: the player's card is the same material as in the session (ui/material.js), and the clock's
// digits are thick glass lying on the picture. Both look only at our own picture, never at anything of the session.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Lens, margin} from './ui/lens.js';
import {DEFAULTS} from './ui/material.js';

const BLUR = DEFAULTS.frost;
const RADIUS = 18; // of the card

// A pane right below card in layer, showing source (the picture of this monitor, at screen) bent and tinted.
export function cardGlass(guard, layer, card, source, screen, tokens) {
    const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
    const pane = new Clutter.Actor({name: 'sp-lock-glass', clip_to_allocation: true, visible: false});
    const lens = new Lens();
    pane.add_effect(lens); // the first effect is applied last
    pane.add_effect(new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius: BLUR * scaleFactor, brightness: 1}));
    const clone = new Clutter.Clone({source});
    pane.add_child(clone);
    layer.insert_child_below(pane, card);

    const place = guard.wrap(() => {
        const {x, y, width, height} = card;
        const m = margin();
        pane.set_position(x - m, y - m);
        pane.set_size(width + 2 * m, height + 2 * m);
        clone.set_position(screen.x - x + m, screen.y - y + m);
        pane.visible = card.visible && width > 0 && height > 0;
        if (pane.visible)
            lens.shape({x, y, width, height}, RADIUS * scaleFactor, tokens, 'regular', m);
    });
    for (const signal of ['notify::x', 'notify::y', 'notify::width', 'notify::height', 'notify::visible', 'notify::allocation'])
        guard.connect(card, signal, place);
    card.bind_property('opacity', pane, 'opacity', GObject.BindingFlags.SYNC_CREATE);
    place();
}

// The shape of a digit is its own coverage: a mask through which the picture is seen, frosted, bent at the rim and lit.
// Its slope at the rim stands for the curve of a thick glass edge.
const DECLARATIONS = `
uniform vec4 frame;  // the actor inside the offscreen texture: offset, size
uniform vec4 part;   // the actor inside the picture: offset, size
uniform vec2 bevel;  // width of the rim in texture coordinates
uniform vec2 reach;  // how far the rim bends, in coordinates of the actor
uniform vec2 frost;  // radius of the frosting, in coordinates of the picture
uniform vec4 shade;  // what is behind the clock for contrast: colour, strength
uniform float body;  // how much of the glass is its own colour`;
const CODE = `
vec2 uv = cogl_tex_coord_in[0].xy;
vec4 self = texture2D(cogl_sampler0, uv);
if (self.a < 0.004) discard; // most of the line is not digit
vec2 slope = vec2(0.0);
float around = 0.0;
for (int i = 0; i < 16; i++) {
    float angle = float(i) * 0.3927;
    vec2 way = vec2(cos(angle), sin(angle));
    float far = texture2D(cogl_sampler0, uv + way * bevel).a;
    float mid = texture2D(cogl_sampler0, uv + way * bevel * 0.62).a;
    float near = texture2D(cogl_sampler0, uv + way * bevel * 0.3).a;
    slope -= way * (far + mid + near);
    around += far + mid + near;
}
float rim = clamp((1.0 - around / 48.0) * 1.7, 0.0, 1.0); // 0 in the middle of a stroke, 1 at its edge
vec2 n = slope / max(length(slope), 0.001);

vec2 p = (uv - frame.xy) / frame.zw;
vec2 behind = part.xy + (p - n * rim * rim * reach) * part.zw; // a lens: the edge shows what is further in
vec3 seen = texture2D(cogl_sampler1, behind).rgb * 2.0;
for (int i = 0; i < 8; i++) {
    float angle = float(i) * 0.7854 + 0.3;
    seen += texture2D(cogl_sampler1, behind + vec2(cos(angle), sin(angle)) * frost * (mod(float(i), 2.0) < 0.5 ? 1.0 : 0.5)).rgb;
}
seen /= 10.0;
float grey = dot(seen, vec3(0.2126, 0.7152, 0.0722));
seen = clamp(mix(vec3(grey), seen, 1.45), 0.0, 1.0);

vec3 ink = self.rgb / max(self.a, 0.001);
float lightInk = step(0.5, dot(ink, vec3(0.2126, 0.7152, 0.0722)));
vec3 colour = mix(mix(seen, shade.rgb, shade.a), ink, body);
// inside, light falls from above: only ever further from the background, so the measured contrast stays
colour = mix(colour, vec3(lightInk), (1.0 - p.y) * 0.16 * (1.0 - rim));

vec2 light = vec2(-0.5, -0.866);
float facing = dot(n, light);
float edge = smoothstep(0.55, 1.0, rim);
colour += edge * min(0.6 * pow(max(facing, 0.0), 1.5) + 0.35 * pow(max(-facing, 0.0), 4.0) + 0.1, 0.55);
colour *= 1.0 - (rim - edge) * 0.22 * max(-facing, 0.0); // thickness: the far side of the edge is in shadow
cogl_color_out = vec4(clamp(colour, 0.0, 1.0) * self.a, self.a) * cogl_color_in;`;

export const DigitsEffect = GObject.registerClass(
class SpacesLockDigitsEffect extends Shell.GLSLEffect {
    // texture: the picture, small; part: [x, y, width, height] of the actor in it, 0..1; size: of the font, px;
    // glass: {shade: [r, g, b], strength, body} as legible() found them; broken: called if it cannot be drawn
    constructor(texture, part, size, {shade, strength, body}, broken) {
        super();
        this._texture = texture;
        this._part = part;
        this._size = size;
        this._shadeColour = [...(shade ?? [0, 0, 0]).map(v => v / 255), strength];
        this._body = body;
        this._broken = broken;
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, DECLARATIONS, CODE, true);
    }

    vfunc_paint_target(node, context) {
        try {
            const [, width, height] = this.get_target_size();
            const pipeline = this.get_pipeline();
            pipeline.set_layer_texture(1, this._texture);
            pipeline.set_layer_filters(1, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            pipeline.set_layer_wrap_mode(1, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
            // Clutter's offscreen texture is 3 pixels larger than the actor, two of them before it
            this._set('frame', [2 / width, 2 / height, (width - 3) / width, (height - 3) / height]);
            this._set('part', this._part);
            const rim = this._size * 0.036, bend = this._size * 0.16, frost = this._size * 0.028;
            this._set('bevel', [rim / width, rim / height]);
            this._set('reach', [bend / (width - 3), bend / (height - 3)]);
            this._set('frost', [frost * this._part[2] / (width - 3), frost * this._part[3] / (height - 3)]);
            this._set('shade', this._shadeColour);
            this._set('body', [this._body]);
        } catch (e) {
            this._broken(e);
        }
        super.vfunc_paint_target(node, context);
    }

    _set(name, values) {
        this.set_uniform_float(this.get_uniform_location(name), values.length, values);
    }
});
