// SPDX-License-Identifier: GPL-2.0-or-later
// The glass of material.js as an effect, shared with the lock screen (package.sh). It goes on an actor that holds a
// picture of what is behind a surface, MARGIN larger than the surface on every side.
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CODE, DECLARATIONS, LEVELS, LIMIT, luminance, MARGIN, REACH} from './material.js';

export const margin = () => MARGIN * St.ThemeContext.get_for_stage(global.stage).scaleFactor;

// Both extensions live in one Shell, each with its own copy of this file: two types of one name cannot be
const NAME = import.meta.url.includes('spaces-lock@') ? 'SpacesLockLens' : 'SpacesLens';

export class Lens extends Shell.GLSLEffect {
    static {
        GObject.registerClass({GTypeName: NAME}, this);
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, DECLARATIONS, CODE, true);
    }

    _set(name, ...values) {
        this.set_uniform_float(this.get_uniform_location(name), values.length, values);
    }

    // surface: {x, y, width, height} on the screen; t: tokens; level: of LEVELS; energy: 0..1, hover or focus
    // pad: the margin its actor was given
    shape({x, y, width, height}, radius, t, level, pad, energy = 0) {
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        const {intensity, refraction, highlights} = t.material;
        const {bevel, bend, gloss} = LEVELS[level];
        this._set('size', width, height);
        this._set('radius', Math.min(radius, width / 2, height / 2));
        // the rim looks no further than its own monitor
        const at = Main.layoutManager.monitors.find(mon => x + width / 2 >= mon.x && x + width / 2 < mon.x + mon.width &&
            y + height / 2 >= mon.y && y + height / 2 < mon.y + mon.height) ?? Main.layoutManager.primaryMonitor;
        this._set('origin', x - at.x, y - at.y);
        this._set('screen', at.width, at.height);
        this._set('margin', pad);
        this._set('px', scaleFactor);
        this._set('optics', bevel * scaleFactor, Math.min(bend * intensity * refraction * scaleFactor, pad / REACH),
            gloss * intensity * highlights, energy);
        this._set('base', ...t.base.map(v => v / 255));
        this._set('limits', 0.04 + (t.alpha - 0.5) * 0.8, luminance(t.dark ? LIMIT.dark : LIMIT.light), t.dark ? 1 : -1);
        this.queue_repaint();
    }
}
