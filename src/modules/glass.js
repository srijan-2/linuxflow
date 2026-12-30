// SPDX-License-Identifier: GPL-2.0-or-later
// One look for GNOME's own surfaces, blur for everybody's, a panel that steps back, and an accent from the wallpaper.
import Gio from 'gi://Gio';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {BoxPointer} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {SwitcherPopup} from 'resource:///org/gnome/shell/ui/switcherPopup.js';

import {DEFAULTS} from '../ui/material.js';
import {asset, Sheet} from '../ui/theme.js';
import {toHex, tokens} from '../ui/tokens.js';
import {panelInk, pickAccent} from './glass/colors.js';
import {panel, pictures, surfaces} from './glass/native.js';
import {AdaptivePanel} from './glass/panel.js';
import {Wallpaper} from './glass/wallpaper.js';

export class Glass {
    constructor({settings, theme}) {
        this._getSettings = settings;
        this._theme = theme;
    }

    enable() {
        this._settings = this._getSettings('glass');
        this._settings.connectObject('changed', () => this._apply(), this);
        this._theme.connectObject('changed', () => this._restyle(), this);
        // in power saver the glass falls back to the plain frosted one, which samples once where it samples three times
        this._power = Gio.PowerProfileMonitor.dup_default();
        this._power.connectObject('notify::power-saver-enabled', () => this._apply(), this);
        this._apply();
    }

    disable() {
        this._settings?.disconnectObject(this);
        this._power?.disconnectObject(this);
        this._theme.disconnectObject(this);
        this._wallpaper?.destroy();
        this._panel?.destroy();
        this._unblur();
        this._sheet?.destroy();
        this._theme.blur = false;
        this._theme.accent = null;
        this._theme.material = DEFAULTS;
        this._power = this._settings = this._wallpaper = this._panel = this._sheet = this._picture = this._css = null;
    }

    _on(key) {
        return this._settings.get_boolean(key);
    }

    _apply() {
        const adaptive = this._on('adaptive-panel');
        if (adaptive && !this._panel) {
            this._panel = new AdaptivePanel();
        } else if (!adaptive) {
            this._panel?.destroy();
            this._panel = null;
        }

        const look = this._on('wallpaper-accent') || adaptive;
        if (look && !this._wallpaper) {
            this._wallpaper = new Wallpaper(picture => {
                this._picture = picture;
                this._recolour();
            });
        } else if (!look) {
            this._wallpaper?.destroy();
            this._wallpaper = this._picture = null;
        }

        this._theme.material = {
            optical: this._on('optical') && !this._power.power_saver_enabled,
            intensity: this._settings.get_double('intensity'),
            refraction: this._settings.get_double('refraction'),
            highlights: this._settings.get_double('highlights'),
            frost: this._settings.get_int('frost'),
        };
        this._theme.blur = this._on('blur');
        if (this._on('blur') && this._on('surfaces'))
            this._blurNative();
        else
            this._unblur();
        this._recolour();
    }

    _recolour() {
        this._theme.accent = this._on('wallpaper-accent') && this._picture ? pickAccent(this._picture) : null;
        this._restyle(); // the panel's ink can change without the accent
    }

    _restyle() {
        const t = this._theme.tokens;
        const o = this._theme.variant({dark: true});
        let css = '';
        if (this._on('surfaces')) {
            const files = {};
            for (const [name, svg] of Object.entries(pictures(t)))
                files[name] = asset(`${name}-${toHex(t.accent).slice(1)}-${toHex(t.ink).slice(1)}.svg`, svg);
            css += surfaces(t, o, files);
        }
        const clear = this._panel ? this._clearPanel(t) : null;
        if (this._panel || css)
            css += panel(t, o, clear?.ink ?? null, !!this._panel);
        const solid = [t.base, Math.max(t.alpha, 0.94)];
        this._panel?.setColours(solid, clear?.background ?? solid);
        if (css === this._css)
            return;
        this._css = css;
        if (css) {
            this._sheet ??= new Sheet('native');
            this._sheet.set(css);
        } else {
            this._sheet?.destroy();
            this._sheet = null;
        }
    }

    _clearPanel(t) {
        if (t.highContrast)
            return null;
        if (!this._picture)
            return {ink: t.ink, background: [t.base, t.alpha]}; // nobody knows what is behind it
        const {width, height} = Main.layoutManager.primaryMonitor;
        const {dark, tint} = panelInk(this._picture, {width, height, panel: Main.panel.height}, t.dark);
        const {ink, base} = tokens({dark});
        return {ink, background: [base, tint]};
    }

    // Menus, switchers, banners and volume displays come and go, so each gets its backdrop when it opens.
    // Dialogs do not need one: GNOME darkens the whole screen behind them.
    _blurNative() {
        if (this._injections)
            return;
        this._backdrops = new Map();
        this._injections = new InjectionManager();
        const blur = actor => this._blur(actor);
        this._injections.overrideMethod(BoxPointer.prototype, 'open', original => function (...args) {
            blur(this.bin.get_child());
            original.apply(this, args);
        });
        this._injections.overrideMethod(SwitcherPopup.prototype, 'show', original => function (...args) {
            const shown = original.apply(this, args);
            if (this._switcherList?.get_parent())
                blur(this._switcherList);
            return shown;
        });
        this._injections.overrideMethod(Object.getPrototypeOf(Main.osdWindowManager), 'show', original => function (...args) {
            original.apply(this, args);
            this._osdWindows?.forEach(osd => blur(osd._hbox));
        });
        Main.messageTray._bannerBin?.connectObject('child-added', (_, banner) => blur(banner), this);
    }

    _blur(actor) {
        if (!actor?.has_style_class_name || actor.name === 'sp-backdrop' || this._backdrops.has(actor))
            return;
        this._backdrops.set(actor, this._theme.backdrop(actor));
        actor.connectObject('destroy', () => this._backdrops?.delete(actor), this);
    }

    _unblur() {
        this._injections?.clear();
        Main.messageTray._bannerBin?.disconnectObject(this);
        for (const [actor, backdrop] of this._backdrops ?? []) {
            actor.disconnectObject(this);
            backdrop.destroy();
        }
        this._injections = this._backdrops = null;
    }
}
