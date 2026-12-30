// SPDX-License-Identifier: GPL-2.0-or-later
// Moves the near parts of a wallpaper against the far ones. The wallpaper itself stays GNOME's own actor; this is an
// effect on it that looks up every pixel along the depth map. At rest it is switched off, so nothing can differ then.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

Gio._promisify(GdkPixbuf.Pixbuf, 'new_from_stream_async', 'new_from_stream_finish');
Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');

const DECLARATIONS = `
uniform vec4 frame; // the actor inside the offscreen texture: offset, size
uniform vec4 view;  // depth map: visible part (size), centre of the camera move (focal)
uniform vec3 camera; // shift of the nearest against the farthest point, zoom
float near(vec2 p) {
    return texture2D(cogl_sampler1, 0.5 + (p - 0.5) * view.xy).r;
}`;
// Walks from near to far until the ray meets the surface, then settles between the last two steps.
const CODE = `
vec2 p = (cogl_tex_coord_in[0].xy - frame.xy) / frame.zw;
p = view.zw + (p - view.zw) / camera.z;
vec2 reach = camera.xy * clamp(min(p, 1.0 - p) * 16.0, 0.0, 1.0); // none at the edges: nothing to show beyond them
float z = 1.0, step = 0.125;
float d = near(p + reach * 0.5);
float gap = d - z, before = gap;
for (int i = 0; i < 8; i++) {
    if (gap >= 0.0) break;
    z -= step;
    before = gap;
    gap = near(p + reach * (z - 0.5)) - z;
}
z += step * clamp(gap / max(gap - before, 0.0001), 0.0, 1.0) * float(z < 1.0);
cogl_color_out = texture2D(cogl_sampler0, (p + reach * (z - 0.5)) * frame.zw + frame.xy);`;

// Both extensions load this file into the one Shell, and a type name can be taken once
export const ParallaxEffect = GObject.registerClass({
    GTypeName: import.meta.url.includes('spaces-lock@') ? 'SpacesLockParallaxEffect' : 'SpacesParallaxEffect',
},
class SpacesParallaxEffect extends Shell.GLSLEffect {
    _init() {
        super._init({enabled: false});
        this._camera = [0, 0, 1];
    }

    set depth(map) {
        this._depth = map;
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, DECLARATIONS, CODE, true);
    }

    // x, y: how far the nearest point moves against the farthest, 1 is the whole width or height; zoom >= 1
    look(x, y, zoom) {
        if (this._camera[0] === x && this._camera[1] === y && this._camera[2] === zoom)
            return;
        this._camera = [x, y, zoom];
        this.enabled = x !== 0 || y !== 0 || zoom !== 1;
        this.queue_repaint();
    }

    vfunc_paint_target(node, context) {
        const [, width, height] = this.get_target_size();
        const pipeline = this.get_pipeline();
        pipeline.set_layer_texture(1, this._depth.texture);
        for (const layer of [0, 1]) {
            pipeline.set_layer_filters(layer, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
            pipeline.set_layer_wrap_mode(layer, Cogl.PipelineWrapMode.CLAMP_TO_EDGE);
        }
        // Clutter's offscreen texture is 3 pixels larger than the actor, two of them before it
        const w = width - 3, h = height - 3;
        this._set('frame', [2 / width, 2 / height, w / width, h / height]);
        this._set('view', [...this._depth.visible(w, h), ...this._depth.focal]);
        this._set('camera', this._camera);
        super.vfunc_paint_target(node, context);
    }

    _set(name, values) {
        this.set_uniform_float(this.get_uniform_location(name), values.length, values);
    }
});

// What the helper left for one picture, in memory.
export class DepthMap {
    // everything equally far: only the camera moves
    static flat() {
        return new DepthMap(new GdkPixbuf.Pixbuf({colorspace: GdkPixbuf.Colorspace.RGB, bits_per_sample: 8, width: 2, height: 2}),
            2, 2, [0.5, 0.5]);
    }

    // rejects if the files are missing or broken
    static async load(folder, cancellable) {
        const [json] = await folder.get_child('meta.json').load_contents_async(cancellable);
        const {size: [width, height], focal} = JSON.parse(new TextDecoder().decode(json));
        const stream = await folder.get_child('depth.png').read_async(0, cancellable);
        const pixbuf = await GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable);
        return new DepthMap(pixbuf, width, height, focal);
    }

    constructor(pixbuf, width, height, focal) {
        if (![width, height, ...focal].every(Number.isFinite) || focal.length !== 2)
            throw new Error('unusable depth data');
        this._size = [width, height];
        this.focal = focal.map(v => Math.min(1, Math.max(0, v)));
        // grey comes back as RGB: keep one of the three, it is a quarter of the memory
        const all = pixbuf.read_pixel_bytes().toArray();
        const [w, h, stride, n] = [pixbuf.width, pixbuf.height, pixbuf.rowstride, pixbuf.n_channels];
        const grey = new Uint8Array(w * h);
        for (let y = 0, i = 0; y < h; y++) {
            for (let x = 0, at = y * stride; x < w; x++, at += n)
                grey[i++] = all[at];
        }
        const image = new Clutter.Image();
        image.set_bytes(grey, Cogl.PixelFormat.R_8, w, h, w);
        this.texture = image.get_texture();
    }

    // the part of the picture GNOME's "zoom" leaves on a screen of this shape
    visible(width, height) {
        const [w, h] = this._size;
        const scale = Math.max(width / w, height / h);
        return [width / (w * scale), height / (h * scale)];
    }
}

const EASE = 0.16; // s until about two thirds of the way to a new target
const BREATH = 1.5; // s, the same for starting to drift
const DRIFT_FRAME = 33; // ms; it moves far less than a pixel in that time
const ZOOM = 0.04;

// Where the camera is, for each monitor. Nothing runs while nothing moves.
export class Camera {
    // look(monitor, x, y, zoom) as ParallaxEffect.look()
    constructor(look) {
        this._look = look;
        this._views = [];
        this._pointer = [0, 0];
        this._options = {still: [], reach: [], follow: false, drift: false};
        this._seconds = 0;
        this._timeline = new Clutter.Timeline({actor: global.stage, duration: 1000, repeat_count: -1});
        this._timeline.connect('new-frame', () => this._step(this._timeline.get_delta() / 1000));
    }

    destroy() {
        this._timeline.stop();
        this._timeline = null;
        this._stopTimer();
    }

    // still: true per monitor where nothing may move; reach: [x, y] per monitor; at once: do not ease
    configure(options, atOnce) {
        this._options = options;
        this._views = options.still.map((_, i) => this._views[i] ?? {x: 0, y: 0, drift: 0});
        if (atOnce)
            this._step(Infinity);
        else
            this._timeline.start();
    }

    // -1..1 each
    point(x, y) {
        this._pointer = [x, y];
        if (!this._timeline.is_playing())
            this._timeline.start();
    }

    get moving() {
        return this._timeline.is_playing() || !!this._timer;
    }

    // tells an effect that has just been made where the camera is
    show(monitor) {
        const {x, y, drift} = this._views[monitor] ?? {x: 0, y: 0, drift: 0};
        const [reachX, reachY] = this._options.reach[monitor] ?? [0, 0];
        const t = this._seconds * 2 * Math.PI;
        this._look(monitor,
            x + drift * reachX * Math.sin(t / 41),
            y + drift * reachY * Math.sin(t / 29),
            1 + drift * ZOOM * (1 - Math.cos(t / 67)) / 2);
    }

    _step(dt) {
        const {still, reach, follow, drift} = this._options;
        const toward = (from, to, time, near) => {
            const next = to + (from - to) * Math.exp(-dt / time);
            return Math.abs(next - to) < near ? to : next;
        };
        let settled = true, drifting = false;
        this._views.forEach((view, i) => {
            const goal = [0, 1].map(k => follow && !still[i] ? -this._pointer[k] * reach[i][k] : 0);
            const drifts = drift && !still[i] ? 1 : 0;
            view.x = toward(view.x, goal[0], EASE, 5e-5); // a tenth of a pixel
            view.y = toward(view.y, goal[1], EASE, 5e-5);
            view.drift = toward(view.drift, drifts, drifts ? BREATH : EASE, 1e-3);
            settled &&= view.x === goal[0] && view.y === goal[1] && view.drift === drifts;
            drifting ||= view.drift > 0;
        });
        if (drifting)
            this._seconds += Math.min(dt, 0.1);
        this._views.forEach((_, i) => this.show(i));
        if (!settled) {
            this._stopTimer();
            return;
        }
        this._timeline.stop();
        if (!drifting) {
            this._stopTimer();
        } else if (!this._timer) {
            this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DRIFT_FRAME, () => {
                this._step(DRIFT_FRAME / 1000);
                return GLib.SOURCE_CONTINUE;
            });
        }
    }

    _stopTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }
}
