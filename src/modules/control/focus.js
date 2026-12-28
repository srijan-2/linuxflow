// SPDX-License-Identifier: GPL-2.0-or-later
// Focus mode (I2): Do Not Disturb, optionally dimmed windows, optionally timed. The state lives in settings, so a
// screen lock (which runs disable()), a logout or a crash neither loses the end time nor the user's old setting.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickMenuToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {formatTime} from 'resource:///org/gnome/shell/misc/dateUtils.js';
import {getLoginManager} from 'resource:///org/gnome/shell/misc/loginManager.js';

import {focusEnd} from './logic.js';
import {install, uninstall} from './quick.js';
import {bannerSettings, giveBack, take} from './quiet.js';

const LENGTHS = {manual: 'Until I turn it off', '25min': '25 minutes', '1h': '1 hour', morning: 'Until tomorrow morning'};
const DIM = 'sp-focus-dim';
const ICON = 'weather-clear-night-symbolic';

const FocusToggle = GObject.registerClass(
class FocusToggle extends QuickMenuToggle {
    constructor(focus) {
        super({title: 'Focus', iconName: ICON, toggleMode: false});
        this._focus = focus;
        this.menu.setHeader(ICON, 'Focus', 'Quiet notifications for a while');
        this._items = new Map();
        for (const [key, label] of Object.entries(LENGTHS)) {
            const item = new PopupMenu.PopupMenuItem(label);
            item.connect('activate', () => focus.start(key));
            this.menu.addMenuItem(item);
            this._items.set(key, item);
        }
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const dim = new PopupMenu.PopupSwitchMenuItem('Dim other windows', focus.settings.get_boolean('focus-dim'));
        dim.connect('toggled', (_i, on) => focus.settings.set_boolean('focus-dim', on));
        focus.settings.connectObject('changed::focus-dim', () => dim.setToggleState(focus.settings.get_boolean('focus-dim')), this);
        this.menu.addMenuItem(dim);
        this.connect('clicked', () => (focus.active ? focus.stop() : focus.start()));
        this.connect('destroy', () => focus.settings.disconnectObject(this));
    }

    sync(active, until, length) {
        this.checked = active;
        this.subtitle = !active ? 'Off' : until ? `Until ${formatTime(new Date(until), {timeOnly: true}).trim()}` : 'On';
        for (const [key, item] of this._items)
            item.setOrnament(active && key === length ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);
    }
});

export class Focus {
    constructor(settings) {
        this.settings = settings;
    }

    get active() {
        return this.settings.get_boolean('focus-active');
    }

    enable() {
        this._banners = bannerSettings();
        this._toggle = new FocusToggle(this);
        this._indicator = install([this._toggle]);
        this._mark = new St.BoxLayout({
            vertical: true, y_align: Clutter.ActorAlign.CENTER, visible: false, accessible_name: 'Focus is on',
        });
        this._mark.add_child(new St.Icon({icon_name: ICON, style_class: 'system-status-icon'}));
        this._mark.add_child(new St.Widget({style_class: 'sp-lume sp-control-lume', x_align: Clutter.ActorAlign.CENTER}));
        this._indicator.add_child(this._mark);
        this._mark.bind_property('visible', this._indicator, 'visible', GObject.BindingFlags.SYNC_CREATE);

        this.settings.connectObject(
            'changed::focus-active', () => this._sync(),
            'changed::focus-until', () => this._sync(),
            'changed::focus-length', () => this._sync(),
            'changed::focus-dim', () => this._sync(), this);
        this._banners.connectObject('changed::show-banners', () => this._bannersChanged(), this);
        getLoginManager().connectObject('prepare-for-sleep', (_m, going) => going || this._check(), this);

        if (this.active) {
            if (!this.settings.get_string('focus-saved'))
                this._own(take); // it was switched off meanwhile, see disable()
            // after a lock, logout or crash: the end may have passed, or the user may have turned Do Not Disturb off
            this._bannersChanged() || this._check();
        }
        this._sync();
    }

    disable() {
        this._banners?.disconnectObject(this);
        this.settings.disconnectObject(this);
        getLoginManager().disconnectObject(this);
        // Switched off rather than locked: Do Not Disturb must not stay behind. Focus takes it again when it comes back.
        if (this._banners && this.active && !Main.sessionMode.isLocked)
            giveBack(this.settings, this._banners);
        this._undim();
        this._clearTimer();
        uninstall(this._indicator);
        this._indicator = this._toggle = this._mark = this._banners = null;
    }

    // length: a key of LENGTHS; without one the last used. Changing the length while on keeps the saved setting.
    start(length = this.settings.get_string('focus-length')) {
        if (!(length in LENGTHS))
            length = 'manual';
        if (!this.active) {
            this._own(take);
            this.settings.set_boolean('focus-active', true);
        }
        this.settings.set_string('focus-length', length);
        this.settings.set_int64('focus-until', focusEnd(length));
    }

    // restore: put Do Not Disturb back as it was; announce: tell the user it ended by itself
    stop({restore = true, announce = false} = {}) {
        if (!this.active)
            return;
        this.settings.set_boolean('focus-active', false);
        this.settings.set_int64('focus-until', 0);
        if (restore)
            this._own(giveBack);
        else
            this.settings.reset('focus-saved');
        if (announce)
            Main.notify('Focus ended', 'Notifications are back as they were.');
    }

    // true when the user switched Do Not Disturb off during focus: that ends it, and their choice stands
    _bannersChanged() {
        if (this._busy || !this.active || !this._banners.get_boolean('show-banners'))
            return false;
        this.stop({restore: false});
        return true;
    }

    // our own change of Do Not Disturb, not the user's
    _own(change) {
        this._busy = true;
        change(this.settings, this._banners);
        this._busy = false;
    }

    _check() {
        const until = this.settings.get_int64('focus-until');
        if (this.active && until && Date.now() >= until)
            this.stop({announce: true});
    }

    _sync() {
        if (!this._toggle)
            return;
        const active = this.active;
        const until = this.settings.get_int64('focus-until');
        this._toggle.sync(active, until, this.settings.get_string('focus-length'));
        this._mark.visible = active;
        this._clearTimer();
        if (active && until) {
            const left = Math.ceil((until - Date.now()) / 1000);
            // long waits are cut in pieces so that a clock change or a suspend cannot make it late by much
            this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, Math.min(Math.max(left, 1), 600), () => {
                this._timer = 0;
                this._check();
                this._sync();
                return GLib.SOURCE_REMOVE;
            });
        }
        if (active && this.settings.get_boolean('focus-dim'))
            this._dim();
        else
            this._undim();
    }

    _clearTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    // Windows of other apps than the one in use get darker.
    _dim() {
        if (!this._dimming) {
            this._dimming = true;
            global.display.connectObject('notify::focus-window', () => this._dimAll(), this);
            global.window_group.connectObject('child-added', () => this._dimAll(), this);
        }
        this._dimAll();
    }

    _dimAll() {
        const tracker = Shell.WindowTracker.get_default();
        const focused = global.display.focus_window;
        const using = focused && tracker.get_window_app(focused);
        for (const actor of global.get_window_actors()) {
            const other = using && tracker.get_window_app(actor.meta_window) !== using;
            const had = actor.get_effect(DIM);
            if (other && !had) {
                const effect = new Clutter.BrightnessContrastEffect();
                effect.set_brightness(-0.3);
                actor.add_effect_with_name(DIM, effect);
            } else if (!other && had) {
                actor.remove_effect_by_name(DIM);
            }
        }
    }

    _undim() {
        if (!this._dimming)
            return;
        this._dimming = false;
        global.display.disconnectObject(this);
        global.window_group.disconnectObject(this);
        global.get_window_actors().forEach(actor => actor.remove_effect_by_name(DIM));
    }
}
