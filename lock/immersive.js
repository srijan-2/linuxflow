// SPDX-License-Identifier: GPL-2.0-or-later
// The large view of what is playing: the cover, light taken from it, a small clock and the controls. It is one part of
// our layer on the lock screen: GNOME's prompt comes over it as over everything else, and a click beside the controls
// asks for that prompt as anywhere. Nothing here takes the keyboard.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';

import {CURVE, TIME} from './ui/motion.js';

const BREATH = 7000; // ms for the cover to come forward, and as long back

const ROUND_DECLARATIONS = 'uniform vec4 frame; uniform vec2 size; uniform float radius;';
const ROUND_CODE = `
vec2 p = (cogl_tex_coord_in[0].xy - frame.xy) / frame.zw * size;
vec2 q = abs(p - size * 0.5) - size * 0.5 + radius;
float d = length(max(q, 0.0)) - radius;
float inside = clamp(0.5 - d, 0.0, 1.0);
float lip = inside * clamp(1.0 + (d + 0.5) / 2.0, 0.0, 1.0); // a fine lit edge, as on the glass
vec4 colour = texture2D(cogl_sampler0, cogl_tex_coord_in[0].xy);
colour.rgb += lip * (0.35 - 0.25 * p.y / size.y) * colour.a;
cogl_color_out = colour * inside * cogl_color_in;`;

const RoundEffect = GObject.registerClass(
class SpacesLockRoundEffect extends Shell.GLSLEffect {
    constructor(radius) {
        super();
        this._radius = radius;
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, ROUND_DECLARATIONS, ROUND_CODE, true);
    }

    vfunc_paint_target(node, context) {
        const [, width, height] = this.get_target_size();
        for (const [name, values] of [['frame', [2 / width, 2 / height, (width - 3) / width, (height - 3) / height]],
            ['size', [width - 3, height - 3]], ['radius', [this._radius]]])
            this.set_uniform_float(this.get_uniform_location(name), values.length, values);
        super.vfunc_paint_target(node, context);
    }
});

const time = seconds => {
    const s = Math.floor(seconds), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};

export class Immersive {
    // screen: the primary monitor; titles: whether names may be shown; collapse: back to the small card
    constructor(guard, media, tokens, screen, titles, collapse) {
        this._guard = guard;
        this._progress = guard.wrap(this._progress.bind(this)); // nobody waits for what it promises
        this._media = media;
        this._tokens = tokens;
        this._screen = screen;
        this._titles = titles;
        const {width, height} = screen;
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        this._scale = scaleFactor;
        const css = pixels => Math.round(pixels / scaleFactor); // St scales CSS and icon sizes itself
        this.actor = new Clutter.Actor({x: screen.x, y: screen.y, width, height, clip_to_allocation: true, visible: false});

        this._light = new Clutter.Actor({width, height});
        this._light.add_effect(new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius: Math.round(height * 0.11), brightness: 0.42}));
        this._tint = new St.Widget({width, height});
        this._cover = new Clutter.Actor();
        this._cover.set_pivot_point(0.5, 0.5);
        this._round = new RoundEffect(height * 0.022);
        this._cover.add_effect(this._round);
        this._note = new St.Icon({icon_name: 'audio-x-generic-symbolic', style: `color: ${tokens.textSoft};`});
        this._note.set_pivot_point(0.5, 0.5);
        this._clock = this._label(`font-size: ${css(height * 0.024)}px; font-weight: 300;`);
        this._title = this._label(`font-size: ${css(height * 0.028)}px; font-weight: 700;`);
        this._artist = this._label(`font-size: ${css(height * 0.019)}px;`, tokens.textSoft);

        const track = `height: 5px; border-radius: 3px; background-color: rgba(255, 255, 255, 0.24);`;
        this._track = new St.Widget({style: track});
        this._done = new St.Widget({style: 'height: 5px; border-radius: 3px; background-color: rgba(255, 255, 255, 0.92);'});
        this._elapsed = this._label('font-size: 0.85em;', tokens.textSoft);
        this._left = this._label('font-size: 0.85em;', tokens.textSoft);

        this._row = new St.BoxLayout({style: 'spacing: 16px;'});
        const button = (name, icon, size, press) => {
            // round, and as large as told here: the theme's own padding would make them ovals
            const across = Math.round(size * height * 1.9);
            const b = new St.Button({
                style_class: 'icon-button', can_focus: false, accessible_name: name,
                style: 'padding: 0; min-width: 0; min-height: 0; border-radius: 999px;', width: across, height: across,
                y_align: Clutter.ActorAlign.CENTER,
                child: new St.Icon({icon_name: icon, icon_size: css(size * height)}),
            });
            b.connect('clicked', guard.wrap(press));
            this._row.add_child(b);
            return b;
        };
        this._shuffle = button('Shuffle', 'media-playlist-shuffle-symbolic', 0.018, () => media.toggleShuffle());
        this._previous = button('Previous', 'media-skip-backward-symbolic', 0.024, () => media.press('Previous'));
        this._play = button('Play', 'media-playback-start-symbolic', 0.034, () => media.press('PlayPause'));
        this._next = button('Next', 'media-skip-forward-symbolic', 0.024, () => media.press('Next'));
        this._loop = button('Repeat', 'media-playlist-repeat-symbolic', 0.018, () => media.cycleLoop());

        this._volume = new Slider(0);
        this._volume.style = '-barlevel-active-background-color: rgba(255, 255, 255, 0.92);' +
            ' -barlevel-background-color: rgba(255, 255, 255, 0.24); color: white;';
        this._volume.can_focus = false;
        this._volume.accessible_name = 'Volume of the player';
        // hidden in the middle of a drag, it would go on following the pointer
        this._volume.connect('notify::mapped', guard.wrap(() => {
            if (!this._volume.mapped && this._volume._dragging)
                this._volume._endDragging();
        }));
        this._volumeId = this._volume.connect('notify::value', guard.wrap(() => (media.volume = this._volume.value)));

        this._close = new St.Button({
            style_class: 'icon-button', can_focus: false, accessible_name: 'Back to the small card',
            style: 'padding: 0; min-width: 0; min-height: 0; border-radius: 999px;',
            child: new St.Icon({icon_name: 'view-restore-symbolic', icon_size: css(height * 0.02)}),
        });
        this._close.connect('clicked', guard.wrap(collapse));

        for (const child of [this._light, this._tint, this._cover, this._note, this._clock, this._title, this._artist, this._track,
            this._done, this._elapsed, this._left, this._row, this._volume, this._close])
            this.actor.add_child(child);
        guard.undo(() => this._stop());
    }

    _label(style, color = this._tokens.text) {
        const label = new St.Label({style: `color: ${color}; text-align: center; ${style}`});
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        return label;
    }

    // words for the small clock
    set clock(words) {
        this._clock.text = words;
    }

    // now: Media.now; art: from art.js or null; end: lowest free pixel of the screen (notifications are below it)
    update(now, art, end) {
        const {width, height} = this._screen;
        this._now = now;
        // from the bottom up, the cover gets what is left
        const column = Math.min(width * 0.9, Math.max(height * 0.46, 360));
        const x = Math.round((width - column) / 2);
        const top = height * 0.075;
        const under = height * (0.27 + (now.volume === null ? 0 : 0.055));
        const side = Math.round(Math.max(height * 0.14, Math.min(height * 0.52, width * 0.8, end - top - under - height * 0.06)));
        let y = Math.round(top);
        // words are as wide as they are, so that they stand in the middle
        const words = (label, gap, max) => {
            label.ensure_style();
            label.set_width(-1);
            put(label, gap, Math.min(label.get_preferred_width(-1)[1], max));
        };
        const put = (actor, gap, w = column, h = -1) => {
            y += Math.round(gap);
            actor.set_position(Math.round((width - w) / 2), y);
            actor.set_size(Math.round(w), h);
            y += Math.round(actor.visible ? h < 0 ? actor.get_preferred_height(w)[1] : h : 0);
        };
        words(this._clock, 0, width * 0.9);
        const coverY = y + Math.round(height * 0.025);
        this._cover.visible = !!art;
        this._note.visible = !art;
        if (art) {
            const scale = side / Math.max(art.width, art.height);
            this._cover.content = art.content;
            put(this._cover, height * 0.025, art.width * scale, Math.round(art.height * scale));
            y = coverY + side;
        } else {
            this._note.icon_size = Math.round(side * 0.4 / this._scale);
            put(this._note, height * 0.025, side, side);
        }
        this._lightUp(art);

        this._title.text = this._titles ? now.title : '';
        this._artist.text = this._titles ? now.artist : '';
        words(this._title, height * 0.026, column);
        words(this._artist, height * 0.008, column);

        const timed = now.length > 0;
        for (const actor of [this._track, this._done, this._elapsed, this._left])
            actor.visible = timed;
        put(this._track, height * 0.022, column, 5 * this._scale);
        this._done.set_position(x, this._track.y);
        this._done.height = 5 * this._scale;
        this._elapsed.set_position(x, this._track.y + 12 * this._scale);
        y += Math.round(height * 0.022);

        const soft = (b, on) => (b.opacity = on ? 255 : 110);
        soft(this._shuffle, now.shuffle);
        soft(this._loop, now.loop !== 'None');
        // one the player has not keeps its place, so that Play stays in the middle
        for (const [b, has] of [[this._shuffle, now.shuffle !== null], [this._loop, now.loop !== null]]) {
            b.reactive = has;
            if (!has)
                b.opacity = 0;
        }
        this._loop.child.icon_name = `media-playlist-repeat${now.loop === 'Track' ? '-song' : ''}-symbolic`;
        for (const [b, can] of [[this._previous, now.previous], [this._next, now.next]]) {
            b.reactive = can;
            soft(b, can);
        }
        this._play.child.icon_name = `media-playback-${now.playing ? 'pause' : 'start'}-symbolic`;
        this._play.accessible_name = now.playing ? 'Pause' : 'Play';
        this._row.ensure_style();
        this._row.set_width(-1);
        put(this._row, height * 0.012, this._row.get_preferred_width(-1)[1]);

        this._volume.visible = now.volume !== null;
        if (now.volume !== null && !this._volume._dragging) {
            GObject.signal_handler_block(this._volume, this._volumeId);
            this._volume.value = now.volume;
            GObject.signal_handler_unblock(this._volume, this._volumeId);
        }
        put(this._volume, height * 0.026, column * 0.62, 24 * this._scale);
        const across = Math.round(height * 0.038);
        this._close.set_size(across, across);
        this._close.set_position(Math.round((width - across) / 2), y + Math.round(height * 0.012));

        this._breathe(now.playing && !!art);
        this._progress();
    }

    // the cover, spread out and blurred, and its liveliest colour falling in from above
    _lightUp(art) {
        this._light.content = art?.content ?? null;
        this._light.visible = !!art;
        const [r, g, b] = art?.accent ?? [70, 80, 110];
        const low = [r, g, b].map(v => Math.round(v * 0.12));
        this._tint.style = `background-gradient-direction: vertical; background-gradient-start: rgba(${r}, ${g}, ${b}, 0.34);` +
            ` background-gradient-end: rgba(${low.join(', ')}, ${art ? 0.82 : 1});`;
        if (!art)
            this._tint.style += ' background-color: rgb(18, 20, 28);';
    }

    _breathe(on) {
        if (on === this._breathing || !this._cover.mapped || this._cover.get_transition('translation-x'))
            return;
        this._breathing = on;
        this._cover.remove_all_transitions();
        if (on) {
            this._cover.ease({
                scale_x: 1.025, scale_y: 1.025, duration: BREATH, mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                repeatCount: -1, autoReverse: true,
            });
        } else {
            this._cover.ease({scale_x: 1, scale_y: 1, duration: TIME.slow, mode: CURVE.enter});
        }
    }

    // once a second while it is seen and playing
    async _progress() {
        const length = this._now?.length;
        if (!length || !this.actor.visible)
            return;
        const at = Math.min(await this._media.position() ?? 0, length);
        this._guard.check();
        this._done.width = Math.max(5, Math.round(this._track.width * at / length));
        this._elapsed.text = time(at);
        this._left.text = `−${time(length - at)}`;
        this._left.set_position(this._track.x + this._track.width - this._left.get_preferred_width(-1)[1], this._elapsed.y);
    }

    // from: [x, y, width] of the small cover on the stage, which the large one grows out of
    open(from) {
        this.actor.visible = true;
        this.actor.opacity = 0;
        this.actor.ease({opacity: 255, duration: TIME.slow, mode: CURVE.enter});
        const part = this._cover.visible ? this._cover : this._note;
        if (from) {
            const [x, y, w] = from;
            const scale = w / part.width;
            part.set({
                scale_x: scale, scale_y: scale,
                translation_x: x - this._screen.x - part.x - (part.width - w) / 2,
                translation_y: y - this._screen.y - part.y - (part.height - w) / 2,
            });
            part.ease({scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0, duration: TIME.slow, mode: CURVE.enter,
                onComplete: this._guard.wrap(() => {
                    this._breathing = undefined;
                    this._breathe(!!this._now?.playing);
                })});
        }
        this.resume();
    }

    close() {
        this._stop();
        this.actor.ease({opacity: 0, duration: TIME.slow, mode: CURVE.enter,
            onComplete: this._guard.wrap(() => (this.actor.visible = false))});
    }

    // no timer while the screen is off or the prompt is in front
    resume() {
        this._progress();
        this._timer ||= GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, this._guard.wrap(() => {
            if (this._now?.playing)
                this._progress();
            return GLib.SOURCE_CONTINUE;
        }));
    }

    _stop() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        for (const part of [this._cover, this._note]) {
            part.remove_all_transitions();
            part.set({scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0});
        }
        this._breathing = undefined;
    }

    pause() {
        this._stop();
    }
}
