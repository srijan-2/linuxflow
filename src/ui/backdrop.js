// SPDX-License-Identifier: GPL-2.0-or-later
// The picture behind one surface, with the surface's own round corners: as optical glass (material.js) that bends it
// at the rim, or, as the fallback, frosted.
// Shell.BlurEffect can blur what is already painted below it, but only as a rectangle, and it sees nothing inside
// actors that GNOME draws off screen (every menu and dialog). So this blurs a clone of the windows and wallpaper
// instead: right corners, right everywhere, and only drawn again when something below really changes.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Lens, margin} from './lens.js';
import {blurRadius} from './material.js';
import {CURVE, TIME} from './motion.js';
import {GLASS} from './tokens.js';

const RADIUS = 48;
const FOLLOWS = ['opacity', 'translation-x', 'translation-y', 'scale-x', 'scale-y', 'pivot-point'];

// Keeps the size it was given, and asks its parent for none: the glass is larger than its surface. A banner's parent
// would cut it back to its own bounds, or, if the glass asked for its size, grow to hold it, and the banner with it,
// and the glass with that, until the banner is as wide as the screen.
class Held extends Clutter.Actor {
    static {
        GObject.registerClass({GTypeName: 'SpacesBackdropActor'}, this);
    }

    vfunc_get_preferred_width() {
        return [0, 0];
    }

    vfunc_get_preferred_height() {
        return [0, 0];
    }

    vfunc_allocate(box) {
        if (this.held)
            box.set_size(...this.held);
        super.vfunc_allocate(box);
    }
}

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
    // source: what is shown behind the surface; an actor with its corner at the stage's.
    // actor: a St.Widget with a surface style. Its parent must not line its children up (no St.BoxLayout):
    // the backdrop becomes the sibling right below it.
    constructor(actor, theme, source = global.window_group) {
        this._actor = actor;
        this._source = source;
        this._theme = theme;
        theme.connectObject('changed', () => this._sync(), this);
        actor.connectObject(
            'notify::mapped', () => this._sync(),
            'notify::allocation', () => this._moved(),
            'style-changed', () => this._shape(),
            'captured-event', (_, event) => this._onPress(event),
            'destroy', () => this.destroy(), this);
        if (actor.track_hover !== undefined) {
            if (actor.reactive)
                actor.track_hover = true;
            actor.connectObject('notify::hover', () => this._stir(), this);
        }
        // the keyboard in any child of it counts as in it
        global.stage.connectObject('notify::key-focus', () => this._stir(), this);
        St.ThemeContext.get_for_stage(global.stage).connectObject('notify::scale-factor', () => {
            this._hide();
            this._sync();
        }, this);
        this._sync();
    }

    destroy() {
        this._hide();
        if (this._later)
            global.compositor.get_laters().remove(this._later);
        this._later = 0;
        this._actor?.disconnectObject(this);
        global.stage.disconnectObject(this);
        St.ThemeContext.get_for_stage(global.stage).disconnectObject(this);
        this._theme?.disconnectObject(this);
        this._theme?.forget(this);
        this._actor = this._theme = null;
    }

    _sync() {
        if (!this._actor.mapped || !this._theme.tokens.blur) {
            this._hide();
            return;
        }
        const {optical, material} = this._theme.tokens;
        if (this._pane && (this._optical !== optical || (optical && this._frost !== material.frost)))
            this._hide(); // the other material, or another blur
        if (!this._pane)
            this._show();
        this._shape();
    }

    _show() {
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        this._pane = new Held({
            name: 'sp-backdrop', clip_to_allocation: true,
            background_color: new Clutter.Color({red: 34, green: 34, blue: 34, alpha: 255}), // the overview's
        });
        this._pane.connect('destroy', () => this._gone()); // also with its parent
        this._pane.set_flags(Clutter.ActorFlags.NO_LAYOUT); // the parent's layout is none of its business
        this._optical = this._theme.tokens.optical;
        this._margin = this._optical ? margin() : 0;
        this._energy = 0;
        this._pressed = false;
        this._frost = this._theme.tokens.material.frost;
        this._effect = this._optical ? new Lens() : new Pane();
        this._pane.add_effect(this._effect); // the first effect is applied last
        const radius = (this._optical ? blurRadius(this._theme.tokens.material.frost) : RADIUS) * scaleFactor;
        if (radius > 0)
            this._pane.add_effect(new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius, brightness: 1}));
        // the glass says so, and the stylesheet stops painting over it
        if (this._optical)
            this._actor.add_style_class_name('sp-glassed');
        this._clone = new Clutter.Clone({source: this._source, opacity: Main.overview.visible && !Main.overview.closing ? 0 : 255});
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
            a.connectObject('notify::allocation', () => this._moved(), this._pane);
        this._place();
    }

    _hide() {
        this._pane?.destroy();
    }

    _gone() {
        this._glow?.stop();
        this._pane = this._clone = this._effect = this._glow = null;
        if (this._optical)
            this._actor?.remove_style_class_name('sp-glassed');
        this._optical = false;
    }

    // pressed, the glass gives: less of the light it has under the pointer
    _onPress(event) {
        const type = event.type();
        if (type === Clutter.EventType.BUTTON_PRESS || type === Clutter.EventType.BUTTON_RELEASE) {
            this._pressed = type === Clutter.EventType.BUTTON_PRESS;
            this._stir();
        }
        return Clutter.EVENT_PROPAGATE;
    }

    // Under the pointer or with the keyboard in it, the glass wakes: more light and a little more bend
    _stir() {
        if (!this._optical || !this._pane)
            return;
        const focus = global.stage.key_focus;
        const to = this._pressed ? 0.35 : this._actor.hover || (focus && this._actor.contains(focus)) ? 1 : 0;
        const from = this._energy;
        this._glow?.stop();
        this._glow = null;
        if (from === to)
            return;
        if (!St.Settings.get().enable_animations) {
            this._energy = to;
            this._shape();
            return;
        }
        this._glow = new Clutter.Timeline({actor: this._pane, duration: TIME.normal});
        this._glow.connect('new-frame', () => {
            const t = this._glow.get_progress();
            this._energy = from + (to - from) * (1 - (1 - t) ** 3);
            this._shape();
        });
        this._glow.start();
    }

    // at once, and once more before the next picture: what is set during a layout can be lost, as under a banner that
    // grows
    _moved() {
        this._place();
        this._later ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._later = 0;
            this._place();
            return false;
        });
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
        const margin = this._margin;
        [this._x, this._y] = [x, y];
        this._pane.set_position(this._pane.x - margin, this._pane.y - margin);
        this._pane.held = [width + 2 * margin, height + 2 * margin];
        this._pane.visible = width > 0 && height > 0; // not laid out yet
        // menus and switchers lay out only the children they know
        this._pane.allocate(new Clutter.ActorBox({
            x1: this._pane.x, y1: this._pane.y,
            x2: this._pane.x + width + 2 * margin, y2: this._pane.y + height + 2 * margin}));
        this._clone.set_position(margin - x, margin - y);
        this._shape();
    }

    _shape() {
        if (!this._pane)
            return;
        const [width, height] = (this._pane.held ?? [0, 0]).map(side => Math.max(0, side - 2 * this._margin));
        const node = this._actor.get_theme_node();
        const radius = Math.min(node.get_border_radius(St.Corner.TOPLEFT), width / 2, height / 2);
        const t = this._theme.tokens;
        if (this._optical) {
            const level = this._actor.has_style_class_name('sp-surface-raised') ? 'thick'
                : this._actor.has_style_class_name('sp-surface-low') ? 'thin' : 'regular';
            this._effect.shape({x: this._x ?? 0, y: this._y ?? 0, width, height}, radius, t, level, this._margin, this._energy);
            return;
        }
        this._effect.set('size', width, height);
        this._effect.set('radius', radius);
        this._effect.set('lift', t.dark ? 0 : 1 - GLASS.range);
        this._effect.queue_repaint();
    }
}
