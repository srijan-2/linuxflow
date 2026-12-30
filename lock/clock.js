// SPDX-License-Identifier: GPL-2.0-or-later
// The digits, and the effect that puts them behind what is in front in the picture.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

const bytes = text => new TextEncoder().encode(text).length; // Pango counts in bytes
const TNUM = 'font-features "tnum=1"'; // digits of one width, so nothing moves when the minute changes

// fonts: one per line of the clock, always the system's own family; size: of the font against the screen;
// top: where the digits begin; gap: between lines and to the date, all shares of the screen
export const STYLES = {
    light: {fonts: ['Light'], size: 0.29, top: 0.11, gap: 0.045},
    bold: {fonts: ['Bold'], size: 0.27, top: 0.11, gap: 0.045},
    stacked: {fonts: ['Condensed Ultra-Bold', 'Condensed Light'], size: 0.25, top: 0.1, gap: 0.035},
};

export const lines = ({fonts}, {hours, minutes}) => fonts.length > 1 ? [hours, minutes] : [`${hours}:${minutes}`];

export function label(text, font, pixels, [red, green, blue] = [0, 0, 0]) {
    const family = Pango.FontDescription.from_string(St.Settings.get().font_name).get_family();
    const description = Pango.FontDescription.from_string(`${family} ${font}`);
    description.set_absolute_size(Math.round(pixels) * Pango.SCALE);
    const actor = new Clutter.Text({text, font_description: description, color: new Clutter.Color({red, green, blue, alpha: 255})});
    // fonts put the colon on the line for small letters; between digits it belongs higher
    const raise = Math.round(0.08 * pixels * Pango.SCALE);
    const colons = [...text.matchAll(/:/g)].map(({index}) => {
        const at = bytes(text.slice(0, index));
        return `, ${at} ${at + 1} rise ${raise}`;
    });
    actor.set_attributes(Pango.AttrList.from_string(`0 -1 ${TNUM}${colons.join('')}`));
    return actor;
}

// Where the ink of a line of digits is inside its actor: [{x, y, width, height}], one for each character.
export function digits(actor) {
    const layout = actor.get_layout();
    const [ink] = layout.get_pixel_extents();
    return [...actor.text].map((_, i, all) => {
        const place = layout.index_to_pos(bytes(all.slice(0, i).join('')));
        return {colon: _ === ':', x: place.x / Pango.SCALE, width: place.width / Pango.SCALE, y: ink.y, height: ink.height};
    });
}

const DECLARATIONS = `
uniform vec4 frame; // the actor inside the offscreen texture: offset, size
uniform vec4 part;  // the actor inside the picture: offset, size`;
const CODE = `
vec2 p = (cogl_tex_coord_in[0].xy - frame.xy) / frame.zw;
float front = texture2D(cogl_sampler1, part.xy + p * part.zw).a;
cogl_color_out = texture2D(cogl_sampler0, cogl_tex_coord_in[0].xy) * cogl_color_in * (1.0 - front);`;

export const BehindEffect = GObject.registerClass(
class SpacesLockBehindEffect extends Shell.GLSLEffect {
    // texture: its alpha is what is in front; part: [x, y, width, height] of the actor in it, 0..1;
    // broken: called if it cannot be drawn
    constructor(texture, part, broken) {
        super();
        this._texture = texture;
        this._part = part;
        this._broken = broken;
    }

    set part(part) {
        this._part = part;
        this.queue_repaint();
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
        } catch (e) {
            this._broken(e);
        }
        super.vfunc_paint_target(node, context);
    }

    _set(name, values) {
        this.set_uniform_float(this.get_uniform_location(name), values.length, values);
    }
});
