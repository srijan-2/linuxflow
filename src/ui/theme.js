// SPDX-License-Identifier: GPL-2.0-or-later
// Keeps the generated stylesheet (tokens.js) loaded and right for the current appearance.
// Emits 'changed' after every update; .tokens holds the current values.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {stylesheet, toHex, tokens} from './tokens.js';

export class Theme extends Signals.EventEmitter {
    constructor(settings) {
        super();
        this._settings = settings;
        this._turn = 0;
        this._accent = null; // set by whoever knows better than GNOME's theme, e.g. from the wallpaper
        this._dir = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'spaces-theme']);
        GLib.mkdir_with_parents(this._dir, 0o700);
        St.Settings.get().connectObject(
            'notify::color-scheme', () => this.update(),
            'notify::high-contrast', () => this.update(), this);
        settings.connectObject(
            'changed::accent', () => this.update(),
            'changed::surface-opacity', () => this.update(), this);
        St.ThemeContext.get_for_stage(global.stage).connectObject('changed', () => this._onThemeChanged(), this);
        this.update();
    }

    destroy() {
        St.Settings.get().disconnectObject(this);
        this._settings.disconnectObject(this);
        St.ThemeContext.get_for_stage(global.stage).disconnectObject(this);
        if (this._file)
            this._theme().unload_stylesheet(this._file);
        this._file = null;
    }

    // '#rrggbb', or null to go back to the accent of GNOME's theme
    set accent(hex) {
        if (hex === this._accent)
            return;
        this._accent = hex;
        this.update();
    }

    update() {
        const fixed = this._settings.get_string('accent');
        const dark = St.Settings.get().color_scheme === St.SystemColorScheme.PREFER_DARK ||
            Main.sessionMode.colorScheme === 'prefer-dark' && St.Settings.get().color_scheme !== St.SystemColorScheme.PREFER_LIGHT;
        this.tokens = tokens({
            dark,
            highContrast: St.Settings.get().high_contrast,
            opacity: this._settings.get_double('surface-opacity'),
            accent: /^#[0-9a-f]{6}$/i.test(fixed) ? fixed : this._accent ?? this._nativeAccent(),
        });
        const css = stylesheet(this.tokens);
        if (css === this._css)
            return;
        this._css = css;
        // St keeps a loaded file as it was, so every version gets the other of two names
        const file = Gio.File.new_for_path(`${this._dir}/theme-${this._turn ^= 1}.css`);
        GLib.file_set_contents(file.get_path(), css);
        this._updating = true;
        if (this._file)
            this._theme().unload_stylesheet(this._file);
        this._theme().load_stylesheet(file);
        this._updating = false;
        this._file = file;
        this.emit('changed');
    }

    _theme() {
        return St.ThemeContext.get_for_stage(global.stage).get_theme();
    }

    // a new GNOME theme can bring another accent
    _onThemeChanged() {
        if (!this._updating)
            this.update();
    }

    // the ring GNOME draws around the active workspace
    _nativeAccent() {
        const probe = new St.Widget({style_class: 'workspace-thumbnail-indicator', visible: false});
        Main.uiGroup.add_child(probe);
        const {red, green, blue} = probe.get_theme_node().get_border_color(St.Side.TOP);
        probe.destroy();
        return toHex([red, green, blue]);
    }
}
