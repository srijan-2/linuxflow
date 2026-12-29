// SPDX-License-Identifier: GPL-2.0-or-later
// What the locked screen shows until the prompt comes: the picture of the desktop, sharp and where it was, and on the
// primary monitor a clock that stands behind what is in front in the picture. All of it is one layer between GNOME's
// blurred background and GNOME's prompt, and it fades exactly as far as GNOME's own transition to the prompt has gone.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {formatDateWithCFormatString} from 'resource:///org/gnome/shell/misc/dateUtils.js';
import {BackgroundManager} from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {BehindEffect, digits, label, lines, STYLES} from './clock.js';
import {Card, Media} from './media.js';
import {current, drawn, foreground, small} from './picture.js';
import {legible, parts, patch, standing} from './readable.js';
import {CURVE, TIME} from './ui/motion.js';
import {tokens} from './ui/tokens.js';

const NEEDED = ['_adjustment', '_backgroundGroup', '_clock', '_notificationsBox', '_stack'];
const LARGE_RATIO = 3; // digits and symbols; small text has 4.5, legible()'s own
const RISE = 0.04; // of the screen: how far the digits come up when they appear
const RIM = 8; // pixels around the digits that belong to them: soft edges, overhanging shapes
const MEDIA_PAUSE = 500; // ms between two updates of the player's card
const NOTIFICATION_RATIO = 7; // GNOME's notification bubbles lighten what is behind their text

const color = ([red, green, blue]) => new Clutter.Color({red, green, blue, alpha: 255});
const around = boxes => {
    const [x, y] = ['x', 'y'].map(k => Math.min(...boxes.map(b => b[k])));
    return {
        x, y, width: Math.max(...boxes.map(b => b.x + b.width)) - x, height: Math.max(...boxes.map(b => b.y + b.height)) - y,
    };
};

export class Face {
    constructor(guard, dialog, settings) {
        this._guard = guard;
        this._dialog = dialog;
        this._settings = settings;
        this._highContrast = St.Settings.get().high_contrast;
        this._textScale = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).get_double('text-scaling-factor');
        this._tokens = tokens({dark: true, highContrast: this._highContrast});
    }

    async show() {
        const {_guard: guard, _dialog: dialog} = this;
        const missing = NEEDED.filter(name => !dialog[name]);
        if (missing.length)
            throw new Error(`this lock screen has no ${missing}`);
        this._screen = Main.layoutManager.primaryMonitor;

        const layer = this._layer = new Clutter.Actor();
        guard.undo(() => this._background?.run_dispose()); // it holds a texture as large as the monitor
        guard.undo(() => layer.destroy());
        guard.undo(() => layer.hide());
        dialog.insert_child_above(layer, dialog._backgroundGroup);
        const follow = () => {
            const prompt = dialog._adjustment.value; // 0: clock, 1: prompt
            const back = !layer.visible && prompt < 1;
            layer.opacity = 255 * (1 - prompt);
            layer.visible = prompt < 1;
            if (back && this._content)
                this._later(); // what changed meanwhile
        };
        guard.connect(dialog._adjustment, 'notify::value', follow);
        follow();

        const {cancellable} = guard;
        const look = await current(cancellable);
        const background = look && await drawn(look);
        if (guard.closed)
            background?.run_dispose(); // the clean-up has already been
        guard.check();
        this._background = background;
        this._showPictures(look?.everywhere);
        this._hideStockClock();
        [this._pixels, this._front] = await Promise.all([
            small(look, this._screen, cancellable),
            this._highContrast ? null : foreground(look?.folder, this._screen, cancellable),
        ]);
        await this._curtain();
        guard.check();
        this._showClock();
    }

    // --- the picture ---

    // everywhere: other monitors show the same as the primary one, not GNOME's wallpaper
    _showPictures(everywhere) {
        const {monitors, primaryIndex} = Main.layoutManager;
        const curtain = this._dialog.get_parent();
        const pictures = monitors.map((monitor, i) => {
            const picture = new Clutter.Actor({
                x: monitor.x, y: monitor.y, width: monitor.width, height: monitor.height, clip_to_allocation: true, visible: false,
            });
            this._layer.add_child(picture);
            // While GNOME is still lowering the lock screen nothing is painted below it, so the picture is there at once
            // and looks as if only the windows had gone. Later it comes out of GNOME's blurred one.
            const appear = () => {
                picture.show();
                picture.opacity = curtain.translation_y ? 255 : 0;
                picture.ease({opacity: 255, duration: TIME.slow, mode: CURVE.enter});
            };
            if (this._background && (i === primaryIndex || everywhere)) {
                const actor = new Meta.BackgroundActor({meta_display: global.display, monitor: i});
                actor.content.background = this._background;
                picture.add_child(actor);
                appear();
            } else {
                const manager = new BackgroundManager({container: picture, monitorIndex: i, controlPosition: false});
                this._guard.undo(() => manager.destroy());
                this._guard.connect(manager, 'loaded', appear);
            }
            return picture;
        });
        const stay = () => pictures.forEach(picture => (picture.translation_y = -curtain.translation_y));
        this._guard.connect(curtain, 'notify::translation-y', stay);
        stay();
    }

    // resolves when GNOME has lowered the lock screen all the way
    _curtain() {
        const curtain = this._dialog.get_parent();
        return new Promise(resolve => {
            const down = () => curtain.translation_y === 0 && resolve();
            this._guard.connect(curtain, 'notify::translation-y', down);
            down();
        });
    }

    // --- the clock ---

    _hideStockClock() {
        // Another extension may have put its clock there, before or after this one was started: then that one stays.
        const clock = this._dialog._clock;
        this._style = clock.constructor.name === 'UnlockDialogClock' ? STYLES[this._settings.get_string('clock-style')] : null;
        if (this._style) {
            this._guard.undo(() => clock.remove_clip());
            clock.set_clip(0, 0, 0, 0); // not opacity or visible: GNOME itself sets those
        }
    }

    _showClock() {
        const {_guard: guard, _dialog: dialog, _settings: settings} = this;
        if (settings.get_boolean('show-media')) {
            const titles = settings.get_boolean('show-media-title') &&
                new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}).get_boolean('show-in-lock-screen');
            this._media = new Media(guard, () => this._onMedia());
            guard.undo(() => this._pause && GLib.source_remove(this._pause));
            this._card = new Card(guard, this._media, this._tokens, titles);
            this._layer.add_child(this._card.actor);
        }
        if (this._style) {
            guard.undo(() => this._stopTime());
            this._startTime();
            guard.connect(global.backend.get_monitor_manager(), 'power-save-mode-changed', () => this._onPowerSave());
        }
        for (const actor of [dialog._stack, dialog._notificationsBox]) {
            guard.connect(actor, 'notify::allocation', () => this._later());
            guard.connect(actor, 'notify::visible', () => this._later());
        }
        const laters = global.compositor.get_laters();
        guard.undo(() => this._waiting && laters.remove(this._waiting));
        this._arrange();
    }

    _later() {
        this._waiting ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, this._guard.wrap(() => {
            this._waiting = 0;
            if (this._layer.visible)
                this._arrange();
            return GLib.SOURCE_REMOVE;
        }));
    }

    // At once, then not again for a while: a player may say something new hundreds of times a second.
    _onMedia() {
        this._missed = !!this._pause;
        if (this._pause)
            return;
        this._later();
        this._pause = GLib.timeout_add(GLib.PRIORITY_DEFAULT, MEDIA_PAUSE, this._guard.wrap(() => {
            this._pause = 0;
            if (this._missed)
                this._onMedia();
            return GLib.SOURCE_REMOVE;
        }));
    }

    _startTime() {
        this._stopTime();
        this._wall = new GnomeDesktop.WallClock({time_only: true}); // as GNOME's: wakes up once a minute
        this._wall.connect('notify::clock', this._guard.wrap(() => this._tick()));
        this._tick();
    }

    _stopTime() {
        this._wall?.run_dispose();
        this._wall = null;
    }

    _tick() {
        this._time = parts(this._wall.clock) ?? {hours: '', minutes: this._wall.clock.trim(), half: ''};
        // the same words GNOME uses, so they are translated
        const date = formatDateWithCFormatString(new Date(), Shell.util_translate_time_string('%A %B %-d'));
        this._date = this._time.half ? `${date} · ${this._time.half}` : date;
        if (this._content && this._layer.visible)
            this._arrange();
    }

    // No clock runs while the screen is off. Mutter says only that something changed, and tells what on the bus.
    async _onPowerSave() {
        const name = 'org.gnome.Mutter.DisplayConfig';
        this._startTime(); // the right time must be there before the screen is
        const reply = await Gio.DBus.session.call(name, '/org/gnome/Mutter/DisplayConfig', 'org.freedesktop.DBus.Properties',
            'Get', new GLib.Variant('(ss)', [name, 'PowerSaveMode']), null, Gio.DBusCallFlags.NONE, -1, this._guard.cancellable);
        if (reply.recursiveUnpack()[0] > 0)
            this._stopTime();
    }

    // Puts everything in its place, again only if something about it has changed.
    _arrange() {
        const {_dialog: dialog, _screen: screen, _card: card} = this;
        const place = actor => {
            const {x1, y1, x2, y2} = actor.get_allocation_box();
            return {x: x1, y: y1, width: x2 - x1, height: y2 - y1};
        };
        const news = dialog._notificationsBox.visible ? place(dialog._notificationsBox) : null;
        const stock = place(dialog._stack);
        const playing = card ? this._media.now : null;
        const text = this._style ? lines(this._style, this._time) : [];
        // Of the player only what changes the room it needs. Building all this anew leaves so much garbage that a
        // player with ever new titles once hung the Shell.
        const plan = JSON.stringify([text.map(line => line.length), this._date, dialog._clock._hint?.text, news,
            playing && [!!playing.title, !!playing.artist], this._style ? null : stock]);
        const fill = () => {
            card.show(playing, screen);
            card.actor.x = Math.round(screen.x + (screen.width - card.actor.width) / 2);
        };
        if (plan === this._plan) {
            this._rows.forEach((row, i) => (row.text = text[i]));
            if (card?.actor.visible)
                fill();
            return;
        }
        this._plan = plan;

        const first = !this._content;
        this._content?.destroy();
        // shades are wide and must not reach another monitor
        this._content = new Clutter.Actor({x: screen.x, y: screen.y, width: screen.width, height: screen.height, clip_to_allocation: true});
        this._layer.add_child(this._content);
        this._rows = [];
        // GNOME's panel is white for its dark blurred picture, and stays white on the sharp one
        const {height: panel} = Main.layoutManager.panelBox;
        this._shade([[{x: 0, y: 0, width: screen.width, height: panel}, {ink: this._tokens.ink, ratio: LARGE_RATIO}]], panel * 4);
        if (news)
            this._shade([[news, {ink: this._tokens.ink, ratio: NOTIFICATION_RATIO}]], screen.height * 0.2);

        const end = (news ? news.y : screen.height) - screen.height * 0.03;
        if (card)
            fill();
        const [, tall] = playing ? card.actor.get_preferred_height(-1) : [0, 0];
        let y = this._style ? this._addClock(text, end) : this._shadeOther(stock);
        if (card) {
            card.actor.visible = !!playing && y + tall < end;
            this._layer.set_child_above_sibling(card.actor, null);
            card.actor.y = Math.round(screen.y + y);
            if (card.actor.visible)
                y += tall + screen.height * 0.03;
        }
        if (this._style && dialog._clock._hint && y + screen.height * 0.04 < end) {
            const hint = new Clutter.Actor();
            const [words, box] = this._line(dialog._clock._hint.text, 0.017, y);
            words.color = color(this._shade([[box, {ink: this._ink}]], box.height * 3, hint));
            hint.add_child(words);
            this._content.add_child(hint);
            dialog._clock._hint.bind_property('opacity', hint, 'opacity', GObject.BindingFlags.SYNC_CREATE);
        }
        if (first)
            this._enter();
    }

    // the clock comes up from behind what is in front
    _enter() {
        for (const actor of [this._content, this._card?.actor].filter(Boolean)) {
            actor.opacity = 0;
            actor.ease({opacity: 255, duration: TIME.slow, mode: CURVE.enter});
        }
        for (const row of this._rows) {
            row.translation_y = this._screen.height * RISE;
            row.ease({translation_y: 0, duration: TIME.slow, mode: CURVE.enter});
        }
    }

    // Darkens or lightens the picture behind text, as much as the text needs, and softly over a wide area so that it does
    // not look like a box. texts: [[box, options of legible()], ...]; the first decides the ink. Returns the ink.
    _shade(texts, along, parent = this._content) {
        let ink, shade, strength = 0;
        for (const [box, options] of texts) {
            const found = legible(this._pixels?.sample(box), {ink, highContrast: this._highContrast, ...options});
            ink = found.ink;
            if (found.strength > strength)
                ({shade, strength} = found);
        }
        if (strength > 0) {
            const box = around(texts.map(([b]) => b)), across = along * 2;
            const [width, height] = [box.width + 2 * across, box.height + 2 * along];
            const {bytes, width: w, height: h} = patch(width, height, across, along, shade, strength);
            const content = new Clutter.Image();
            content.set_bytes(bytes, Cogl.PixelFormat.RGBA_8888, w, h, w * 4);
            parent.insert_child_at_index(new Clutter.Actor({content, x: box.x - across, y: box.y - along, width, height}), 0);
        }
        return ink;
    }

    // The clock of GNOME or of another extension: only what is behind it is ours. Returns where it ends.
    _shadeOther(box) {
        const find = actor => actor instanceof St.Label ? actor : actor.get_children().map(find).find(Boolean);
        const color = find(this._dialog._clock)?.get_theme_node().get_foreground_color();
        this._shade([[box, {ink: color ? [color.red, color.green, color.blue] : this._tokens.ink}]], this._screen.height * 0.2);
        return box.y + box.height + this._screen.height * 0.03;
    }

    // Digits and date. Returns where they end.
    _addClock(text, end) {
        const {_screen: screen, _style: style, _front: front} = this;
        const panel = Main.layoutManager.panelBox.height;
        const top = Math.max(style.top * screen.height, panel * 1.5);
        const wanted = Math.min(screen.height, screen.width * 0.62) * this._settings.get_double('clock-size');
        // digits are 0.7 of the font's size; smaller when a long list of notifications needs the room
        const size = Math.min(wanted, (end - top) / (text.length * (style.size * 0.7 + style.gap) + 0.08));

        const group = new Clutter.Actor({clip_to_allocation: true});
        const inside = new Clutter.Actor(); // so that everything has the coordinates of the screen
        group.add_child(inside);
        this._content.add_child(group);
        // one below the other by the ink of the digits: fonts leave very different space around it
        let y = top;
        const cells = text.flatMap((line, i) => {
            const row = label(line, style.fonts[i], size * style.size);
            inside.add_child(row);
            this._rows.push(row);
            const ink = digits(row);
            row.set_position(Math.round((screen.width - row.width) / 2), Math.round(y - ink[0].y));
            y += ink[0].height + size * style.gap;
            return ink.map(cell => ({...cell, x: cell.x + row.x, y: cell.y + row.y}));
        });

        const shifts = [0, 0.03, -0.03, 0.06, 0.09, 0.12].map(share => Math.round(share * screen.height))
            .filter(shift => shift < end - y - size * 0.08 && top + shift > panel);
        const shift = front ? standing(cells, box => front.pixels.cover(box), shifts) : null;
        const block = around(cells);
        if (shift) {
            this._rows.forEach(row => (row.y += shift));
            block.y += shift;
            y += shift;
        }

        const [date, dateBox] = this._line(this._date, 0.032, y);
        this._ink = this._shade([[block, {ratio: LARGE_RATIO}], [dateBox, {}]], screen.height * 0.22);
        [...this._rows, date].forEach(words => (words.color = color(this._ink)));
        this._content.add_child(date);

        const [x1, y1] = [block.x, block.y].map(v => Math.max(0, Math.floor(v) - RIM));
        const part = {
            x: x1, y: y1, width: Math.min(screen.width, Math.ceil(block.x + block.width) + RIM) - x1,
            height: Math.ceil(block.y + block.height + RISE * screen.height) + RIM - y1,
        };
        group.set_position(part.x, part.y);
        group.set_size(part.width, part.height);
        inside.set_position(-part.x, -part.y);
        if (shift !== null) {
            // not at once: nothing may be destroyed while it is being painted
            const broken = e => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => (this._guard.fail(e), GLib.SOURCE_REMOVE));
            group.add_effect(new BehindEffect(front.texture, front.pixels.share(part), broken));
        }

        return dateBox.y + dateBox.height + screen.height * 0.03;
    }

    // One small line: [actor, its box]
    _line(text, share, y) {
        const {_screen: screen} = this;
        const words = label(text, 'Medium', screen.height * share * this._textScale);
        words.ellipsize = Pango.EllipsizeMode.END;
        words.width = Math.min(words.width, screen.width * 0.9);
        words.set_position(Math.round((screen.width - words.width) / 2), Math.round(y));
        return [words, {x: words.x, y: words.y, width: words.width, height: words.height}];
    }
}
