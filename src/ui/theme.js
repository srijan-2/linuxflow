// SPDX-License-Identifier: GPL-2.0-or-later
// Keeps the generated stylesheet (tokens.js) loaded and right for the current appearance.
// Emits 'changed' after every update; .tokens holds the current values.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Backdrop} from './backdrop.js';
import {DEFAULTS} from './material.js';
import {stylesheet, toHex, tokens} from './tokens.js';

const DIR = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'spaces-theme']);
const context = () => St.ThemeContext.get_for_stage(global.stage);

// One generated stylesheet. St remembers a file as it was when loaded, so every version gets the other of two names.
export class Sheet {
    constructor(name) {
        this._name = name;
        this._turn = 0;
    }

    set(css) {
        const old = this._file;
        this._file = Gio.File.new_for_path(asset(`${this._name}-${this._turn ^= 1}.css`, css));
        const theme = context().get_theme();
        if (old)
            theme.unload_stylesheet(old);
        theme.load_stylesheet(this._file);
    }

    destroy() {
        if (this._file)
            context().get_theme().unload_stylesheet(this._file);
        this._file = null;
    }
}

// Writes a generated file and returns its path. Pictures must have another name for other contents.
export function asset(name, contents) {
    GLib.mkdir_with_parents(DIR, 0o700);
    const path = `${DIR}/${name}`;
    GLib.file_set_contents(path, contents);
    return path;
}

export class Theme extends Signals.EventEmitter {
    constructor(settings) {
        super();
        this._settings = settings;
        this._accent = null; // set by whoever knows better than GNOME's theme, e.g. from the wallpaper
        this._blur = false; // the Glass module turns it on
        this._backdrops = new Set();
        this._material = DEFAULTS;
        this._sheet = new Sheet('theme');
        St.Settings.get().connectObject(
            'notify::color-scheme', () => this.update(),
            'notify::high-contrast', () => this.update(), this);
        settings.connectObject(
            'changed::accent', () => this.update(),
            'changed::surface-opacity', () => this.update(), this);
        context().connectObject('changed', () => this._onThemeChanged(), this);
        this.update();
    }

    destroy() {
        St.Settings.get().disconnectObject(this);
        this._settings.disconnectObject(this);
        context().disconnectObject(this);
        [...this._backdrops].forEach(b => b.destroy());
        this.blur = false;
        this._gone = true;
        this._sheet.destroy();
    }

    // '#rrggbb', or null to go back to the accent of GNOME's theme
    set accent(hex) {
        if (hex === this._accent)
            return;
        this._accent = hex;
        this.update();
    }

    // Whether backdrops are drawn. Off, surfaces get more solid instead.
    set blur(on) {
        if (on === this._blur)
            return;
        this._blur = on;
        // window_group has no size of its own, and a clone of something without a size stays empty
        const size = () => global.window_group.set_size(...on ? global.stage.get_size() : [-1, -1]);
        if (on)
            global.stage.connectObject('notify::width', size, 'notify::height', size, this);
        else
            global.stage.disconnectObject(this);
        size();
        this.update();
    }

    // How the glass behaves (material.js DEFAULTS). Set by Glass only.
    set material(values) {
        if (JSON.stringify(values) === JSON.stringify(this._material))
            return;
        this._material = values;
        this._css = null; // the stylesheet may stay the same, the shader's numbers do not
        this.update();
    }

    // Blurs what is behind a surface while it is on screen: theme.backdrop(actor), once. It follows the actor's size,
    // place, corner radius, opacity, translation and scale, is skipped when blur is off or in high contrast, and goes
    // with the actor. source: see Backdrop. The actor's parent must not line its children up (no St.BoxLayout). destroy() removes it earlier.
    backdrop(actor, source) {
        const backdrop = new Backdrop(actor, this, source);
        this._backdrops.add(backdrop);
        return backdrop;
    }

    forget(backdrop) {
        this._backdrops.delete(backdrop);
    }

    // The same look for something that is always dark or light, like GNOME's overview
    variant(options) {
        return tokens({...this._options, ...options});
    }

    update() {
        if (this._gone)
            return;
        const fixed = this._settings.get_string('accent');
        const {high_contrast: highContrast} = St.Settings.get();
        this._options = {
            dark: highContrast || Main.getStyleVariant() !== 'light', // GNOME's high contrast theme is always dark
            highContrast,
            opacity: this._settings.get_double('surface-opacity'),
            accent: /^#[0-9a-f]{6}$/i.test(fixed) ? fixed : this._accent ?? this._nativeAccent(),
            blur: this._blur,
            material: this._material,
        };
        this.tokens = tokens(this._options);
        const css = `/* blur: ${this.tokens.blur} */\n${stylesheet(this.tokens)}`;
        if (css === this._css)
            return;
        this._css = css;
        this._updating = true;
        this._sheet.set(css);
        this.emit('changed');
        this._updating = false;
    }

    // a new GNOME theme can bring another accent
    _onThemeChanged() {
        if (!this._updating)
            this.update();
    }

    // the number GNOME shows on each screen while the display settings are open
    _nativeAccent() {
        const probe = new St.Widget({style_class: 'osd-monitor-label', visible: false});
        Main.uiGroup.add_child(probe);
        const {red, green, blue} = probe.get_theme_node().get_background_color();
        probe.destroy();
        return toHex([red, green, blue]);
    }
}
