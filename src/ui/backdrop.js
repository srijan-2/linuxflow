// SPDX-License-Identifier: GPL-2.0-or-later
// The blurred picture behind one surface, with the surface's own round corners.
// Shell.BlurEffect can blur what is already painted below it, but only as a rectangle, and it sees nothing inside
// actors that GNOME draws off screen (every menu and dialog). So this blurs a clone of the windows and wallpaper
// instead: right corners, right everywhere, and only drawn again when something below really changes.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from './motion.js';
import {GLASS} from './tokens.js';

const RADIUS = 48;
const FOLLOWS = ['opacity', 'translation-x', 'translation-y', 'scale-x', 'scale-y', 'pivot-point'];

class Pane extends Shell.GLSLEffect {
    static {
        GObject.registerClass(this);
    }

    // The texture is 3 px bigger than the actor, 2 of them before it (clutter_actor_box_enlarge_for_effects).
    // The shape ends half a pixel inside, below the surface's own edge.
    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT,
            'uniform vec2 size; uniform float radius; uniform float lift;', `
            vec2 p = cogl_tex_coord_in[0].xy * (size + 3.0) - 2.0;
            vec2 q = abs(p - size * 0.5) - (size * 0.5 - radius);
            float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
            float grey = dot(cogl_color_out.rgb, vec3(0.2126, 0.7152, 0.0722));
            vec3 colour = clamp(mix(vec3(grey), cogl_color_out.rgb, ${GLASS.saturation.toFixed(2)}), 0.0, 1.0);
            colour = colour * ${GLASS.range.toFixed(2)} + lift * cogl_color_out.a;
            cogl_color_out = vec4(colour, cogl_color_out.a) * clamp(-d, 0.0, 1.0);`, false);
    }

    set(name, ...values) {
        this.set_uniform_float(this.get_uniform_location(name), values.length, values);
    }
}

export class Backdrop {
    // actor: a St.Widget with a surface style. Its parent must not line its children up (no St.BoxLayout):
    // the backdrop becomes the sibling right below it.
    constructor(actor, theme) {
        this._actor = actor;
        this._theme = theme;
        theme.connectObject('changed', () => this._sync(), this);
        actor.connectObject(
            'notify::mapped', () => this._sync(),
            'notify::allocation', () => this._place(),
            'style-changed', () => this._shape(),
            'destroy', () => this.destroy(), this);
        this._sync();
    }

    destroy() {
        this._hide();
        this._actor?.disconnectObject(this);
        this._theme?.disconnectObject(this);
        this._theme?.forget(this);
        this._actor = this._theme = null;
    }

    _sync() {
        if (!this._actor.mapped || !this._theme.tokens.blur) {
            this._hide();
            return;
        }
        if (!this._pane)
            this._show();
        this._shape();
    }

    _show() {
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        this._pane = new Clutter.Actor({
            name: 'sp-backdrop', clip_to_allocation: true,
            background_color: new Clutter.Color({red: 34, green: 34, blue: 34, alpha: 255}), // the overview's
        });
        this._pane.connect('destroy', () => (this._pane = this._clone = this._effect = null)); // also with its parent
        this._pane.set_flags(Clutter.ActorFlags.NO_LAYOUT); // the parent's layout is none of its business
        this._effect = new Pane();
        this._pane.add_effect(this._effect); // the first effect is applied last
        this._pane.add_effect(new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius: RADIUS * scaleFactor, brightness: 1}));
        this._clone = new Clutter.Clone({source: global.window_group, opacity: Main.overview.visible ? 0 : 255});
        this._pane.add_child(this._clone);
        // St.Bin takes one child only, so go below the bin instead
        this._above = this._actor;
        while (this._above.get_parent() instanceof St.Bin)
            this._above = this._above.get_parent();
        this._above.get_parent().insert_child_below(this._pane, this._above);
        for (const name of FOLLOWS)
            this._actor.bind_property(name, this._pane, name, GObject.BindingFlags.SYNC_CREATE);
        // the windows are not what is behind it in the overview
        const fade = opacity => this._clone.ease({opacity, duration: TIME.slow, mode: CURVE.move});
        Main.overview.connectObject('showing', () => fade(0), 'hiding', () => fade(255), this._pane);
        // moving any parent moves it over another part of the picture
        for (let a = this._actor.get_parent(); a && a !== Main.uiGroup; a = a.get_parent())
            a.connectObject('notify::allocation', () => this._place(), this._pane);
        this._place();
    }

    _hide() {
        this._pane?.destroy();
    }

    _place() {
        if (!this._pane)
            return;
        // where it rests on the stage; not get_transformed_position(), which would freeze a passing animation
        let [x, y] = [0, 0];
        for (let a = this._actor; a; a = a.get_parent()) {
            [x, y] = [x + a.allocation.x1, y + a.allocation.y1];
            if (a === this._above)
                this._pane.set_position(x, y);
        }
        const [width, height] = this._actor.allocation.get_size();
        this._pane.set_size(width, height);
        this._pane.visible = width > 0 && height > 0; // not laid out yet
        // menus and switchers lay out only the children they know
        this._pane.allocate(new Clutter.ActorBox({
            x1: this._pane.x, y1: this._pane.y, x2: this._pane.x + width, y2: this._pane.y + height}));
        this._clone.set_position(-x, -y);
        this._shape();
    }

    _shape() {
        if (!this._pane)
            return;
        const {width, height} = this._pane;
        const radius = this._actor.get_theme_node().get_border_radius(St.Corner.TOPLEFT);
        this._effect.set('size', width, height);
        this._effect.set('radius', Math.min(radius, width / 2, height / 2));
        this._effect.set('lift', this._theme.tokens.dark ? 0 : 1 - GLASS.range);
        this._effect.queue_repaint();
    }
}
