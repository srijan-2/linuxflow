// SPDX-License-Identifier: GPL-2.0-or-later
// One icon of the dock. It is laid out once; after that the lens only moves (this) and scales (button) it.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';
import St from 'gi://St';

import {CURVE, reduced, TIME} from '../../ui/motion.js';
import {rgba} from '../../ui/tokens.js';
import {GAP, INNER, OUTER} from './logic.js';

const LAUNCH = 8000; // ms to wait for a window at most
const LUME = 24, DOT = 4;
const RENDER = 2; // icons are drawn at twice their size: sharp when magnified, and exactly halved at rest

export class Item extends St.Widget {
    static {
        GObject.registerClass(this);
    }

    // app: null for the app grid button
    constructor(app, name, theme) {
        super({name: 'sp-dock-item'});
        this.app = app;
        this.title = name;
        this._theme = theme;
        this._windows = 0;
        this.button = new St.Button({
            can_focus: true, track_hover: true, accessible_role: Atk.Role.PUSH_BUTTON, accessible_name: name,
            button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO,
            child: new St.Widget({x_expand: true, y_expand: true}),
        });
        this.button.connect('notify::hover', () => this._state('hover', this.button.hover && this._plain));
        this.button.connect('notify::pressed', () => this._state('active', this.button.pressed));
        this.button.connect('key-focus-in', () => this._state('focus', true));
        this.button.connect('key-focus-out', () => this._state('focus', false));
        this.add_child(this.button);
        this._tile = new St.Widget({style_class: 'sp-row', style: 'padding: 0;'});
        this.button.child.add_child(this._tile);

        this._marks = new St.BoxLayout({
            style_class: 'sp-dock-marks', x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
        });
        this._lume = new St.Widget({style_class: 'sp-lume', pivot_point: new Graphene.Point({x: 0.5, y: 0.5}), visible: false});
        this._marks.add_child(this._lume);
        this._dots = [0, 1, 2].map(() => new St.Widget({visible: false}));
        this._dots.forEach(dot => this._marks.add_child(dot));
        this._strip = new St.Widget({layout_manager: new Clutter.BinLayout()});
        this._strip.add_child(this._marks);
        this.add_child(this._strip);

        this._badge = new St.Label({style_class: 'sp-badge', visible: false});
        this.add_child(this._badge);
        this.connect('destroy', () => this._stopTimer());
    }

    _state(name, on) {
        this._tile[on ? 'add_style_pseudo_class' : 'remove_style_pseudo_class'](name);
    }

    // m: metrics(); side: the edge of the screen; plain: no magnification, so hovering has to show in another way
    lay(m, side, plain) {
        const {icon, slot, unit} = m;
        this._plain = plain;
        const vertical = side !== 'bottom';
        const S = this._size = icon * unit;
        const depth = this.depth = S + (INNER + OUTER + GAP) * unit;
        // the icon's corner, and the point it grows from: the middle of its side at the screen edge
        const along = (slot - S) / 2;
        const across = side === 'left' ? (OUTER + GAP) * unit : INNER * unit;
        const [x, y] = this._at = vertical ? [across, along] : [along, across];
        this._pivot = {bottom: [slot / 2, y + S], left: [x, slot / 2], right: [x + S, slot / 2]}[side];
        const [width, height] = vertical ? [depth, slot] : [slot, depth];
        this.set_size(width, height);
        this.button.set_size(width, height);
        this.button.pivot_point = new Graphene.Point({x: this._pivot[0] / width, y: this._pivot[1] / height});

        const rim = 2 * unit; // clear of the marks
        this._tile.set({x: x - rim, y: y - rim, width: S + 2 * rim, height: S + 2 * rim});
        this._picture?.destroy();
        this._picture = this.app?.create_icon_texture(icon * RENDER) ??
            new St.Icon({icon_name: 'view-app-grid-symbolic', icon_size: icon * 1.5, style_class: 'sp-text'}); // look larger than they are
        const inset = this.app ? 0 : S / 8;
        this._picture.set({
            x: x + inset, y: y + inset, width: (S - 2 * inset) * RENDER, height: (S - 2 * inset) * RENDER,
            scale_x: 1 / RENDER, scale_y: 1 / RENDER,
        });
        this.button.child.add_child(this._picture);
        this._layProgress();

        // the marks lie between the icon and the edge of the bar
        this._marks.vertical = vertical;
        const thick = DOT * unit, middle = 3 * unit;
        const from = {bottom: y + S + middle, left: x - middle - thick, right: x + S + middle}[side];
        this._strip.set(vertical ? {x: from, y: 0, width: thick, height: slot} : {x: 0, y: from, width: slot, height: thick});
        const long = Math.min(LUME, icon / 2) * unit, thin = 3 * unit;
        this._lume.set(vertical ? {width: thin, height: long} : {width: long, height: thin});
        this._sweep = {name: vertical ? 'translation_y' : 'translation_x', way: (S - long) / 2};
        for (const actor of [this._lume, ...this._dots])
            actor.set({x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this.paint(unit);
        this._layBadge();
        this.place(0, 1, vertical);
        if (this.launching)
            this._runLight();
    }

    // the marks have no class of their own
    paint(unit = this._unit) {
        this._unit = unit;
        const {ink, highContrast} = this._theme.tokens;
        const style = `background-color: ${rgba(ink, highContrast ? 1 : 0.6)}; border-radius: ${DOT / 2}px; width: ${DOT}px; height: ${DOT}px;`;
        this._dots.forEach(dot => (dot.style = style));
    }

    // where the lens puts it
    place(along, scale, vertical) {
        this[vertical ? 'translation_y' : 'translation_x'] = along;
        this.button.set_scale(scale, scale);
        if (this._badge.visible) { // stays its size and sharp, at the icon's corner
            this._badge.translation_x = (this._at[0] + this._size - this._pivot[0]) * (scale - 1);
            this._badge.translation_y = (this._at[1] - this._pivot[1]) * (scale - 1);
        }
    }

    // windows: how many to mark. all: how many the app has anywhere
    update({windows, active, badge, all}) {
        if (this.launching && (all > this._before || active && !this.active)) // or its only window was brought here
            this.stopLaunch();
        const dots = Math.min(windows, 3) - (active ? 1 : 0);
        this._dots.forEach((dot, i) => (dot.visible = i < dots));
        if (active && !this.active && !this.launching)
            this._light();
        this.active = active;
        if (!active && !this.launching)
            this._lume.hide();

        this._entry = badge;
        this._badge.text = badge.text;
        this._badge.visible = badge.text !== '';
        this._layBadge();
        this._layProgress();
        if (badge.urgent && !this._urgent)
            this._hop();
        this._urgent = badge.urgent;

        const parts = [this.title];
        if (windows)
            parts.push(windows === 1 ? '1 window' : `${windows} windows`);
        if (badge.text)
            parts.push(badge.text === '!' ? 'needs attention' : `${badge.text} unread`);
        if (badge.progress !== null)
            parts.push(`${Math.round(badge.progress * 100)} %`);
        this.button.accessible_name = parts.join(', ');
    }

    _layBadge() {
        if (!this._badge.visible || !this._at || !this._badge.get_stage())
            return;
        const [, width] = this._badge.get_preferred_width(-1);
        this._badge.set_position(Math.round(this._at[0] + this._size + 4 * this._unit - width), this._at[1] - 4 * this._unit);
    }

    _layProgress() {
        const value = this._entry?.progress ?? null;
        this._track?.destroy();
        this._track = null;
        if (value === null || !this._at)
            return;
        const {base, ink, hairline} = this._theme.tokens;
        const u = this._unit, width = this._size - 8 * u;
        this._track = new St.Widget({ // lies on any icon, so it brings its own ground
            style: `background-color: ${rgba(base, 1)}; border-radius: 4px; box-shadow: 0 0 0 1px ${hairline};`,
            x: this._at[0] + 4 * u, y: this._at[1] + this._size - 12 * u, width, height: 8 * u,
        });
        this._track.add_child(new St.Widget({
            style: `background-color: ${rgba(ink, 1)}; border-radius: 2px;`,
            x: 2 * u, y: 2 * u, width: Math.max(4 * u, Math.round((width - 4 * u) * value)), height: 4 * u,
        }));
        this.button.child.add_child(this._track);
    }

    _light() {
        this._lume.remove_all_transitions();
        this._lume.set({visible: true, translation_x: 0, translation_y: 0, opacity: 255});
        const name = this._sweep?.name === 'translation_y' ? 'scale_y' : 'scale_x';
        this._lume[name] = DOT / LUME;
        this._lume.ease({[name]: 1, duration: TIME.normal, mode: CURVE.enter});
    }

    // Someone started this app: the icon gives way like a key, and the light looks for the window until it is there.
    launch() {
        if (this.launching || !this.app)
            return;
        this.launching = true;
        this._before = this.app.get_n_windows();
        this._stopTimer();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LAUNCH, () => {
            this._timer = 0;
            this.stopLaunch();
            return GLib.SOURCE_REMOVE;
        });
        const face = this.button.child;
        face.pivot_point = new Graphene.Point({x: this.button.pivot_point.x, y: this.button.pivot_point.y});
        face.ease({
            scale_x: 0.88, scale_y: 0.88, duration: TIME.quick, mode: CURVE.enter,
            onComplete: () => face.ease({scale_x: 1, scale_y: 1, duration: TIME.normal, mode: CURVE.enter}),
        });
        this._runLight();
    }

    _runLight() {
        const {name, way} = this._sweep;
        this._light();
        if (reduced()) {
            this._lume.opacity = 128; // the only difference that needs no motion
            return;
        }
        this._lume[name] = -way;
        this._lume.ease({[name]: way, duration: 2 * TIME.slow, mode: Clutter.AnimationMode.EASE_IN_OUT_SINE, repeatCount: -1, autoReverse: true});
    }

    stopLaunch() {
        if (!this.launching)
            return;
        this.launching = false;
        this._stopTimer();
        this._lume.remove_all_transitions();
        this._lume.opacity = 255;
        this._lume.scale_x = this._lume.scale_y = 1;
        this._lume.ease({
            translation_x: 0, translation_y: 0, opacity: this.active ? 255 : 0, duration: TIME.normal, mode: CURVE.enter,
            onComplete: () => (this._lume.visible = this.active || this.launching),
        });
    }

    _stopTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    // once, when the app starts asking for attention; the badge stays
    _hop() {
        if (reduced() || !this._pivot)
            return;
        const away = Math.sign(this._at[0] + this._size / 2 - this._pivot[0]) * 10;
        const [name, by] = away ? ['translation_x', away] : ['translation_y', -10];
        this.button.child.ease({[name]: by, duration: TIME.normal, mode: CURVE.enter, repeatCount: 3, autoReverse: true});
    }

    get picture() {
        return this._picture;
    }

    // the icon at rest, relative to this actor
    get box() {
        return {x: this._at[0], y: this._at[1], size: this._size};
    }
}
