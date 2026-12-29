// SPDX-License-Identifier: GPL-2.0-or-later
// Like GNOME's window switcher, for the windows at hand only: those of the group, or else of this workspace.
// The keyboard grab, letting go of the modifier and scrolling are GNOME's.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {SwitcherList, SwitcherPopup} from 'resource:///org/gnome/shell/ui/switcherPopup.js';

import {caption, preview, titleOf} from './preview.js';

const WIDTH = 220, HEIGHT = 140;

const List = GObject.registerClass(class SpacesTilingList extends SwitcherList {
    _init(windows) {
        super._init(false);
        this.style_class = 'sp-surface-raised sp-tiling-switcher';
        const {scaleFactor: k} = St.ThemeContext.get_for_stage(global.stage);
        for (const window of windows) {
            const box = new St.BoxLayout({vertical: true});
            box.add_child(new St.Bin({child: preview(window, WIDTH * k, HEIGHT * k), width: WIDTH * k, height: HEIGHT * k}));
            const name = caption(window, WIDTH * k);
            box.add_child(name);
            box.add_child(new St.Widget({
                style_class: 'sp-lume', width: 24, height: 3, opacity: 0, x_align: Clutter.ActorAlign.CENTER,
            }));
            this.addItem(box, name.get_last_child());
            Object.assign(this._items.at(-1), {style_class: 'sp-row sp-tiling-item', accessible_name: titleOf(window)});
        }
    }

    highlight(index, justOutline) {
        super.highlight(index, justOutline);
        this._items.forEach((item, i) => (item.child.get_last_child().opacity = i === index ? 255 : 0));
    }
});

export const Switcher = GObject.registerClass(class SpacesTilingSwitcher extends SwitcherPopup {
    // action: what the shortcut that opened it is called while it is open
    _init(windows, action) {
        super._init(windows);
        this._action = action;
        this._switcherList = new List(windows);
        for (const window of windows)
            window.connectObject('unmanaged', () => this._gone(window), this);
    }

    _gone(window) {
        const i = this._items.indexOf(window);
        this._items.splice(i, 1);
        this._switcherList.removeItem(i);
    }

    // The shortcut again goes on, with Shift it goes back: one key to set instead of two.
    vfunc_key_press_event(event) {
        const shift = Clutter.ModifierType.SHIFT_MASK;
        const state = event.get_state();
        const action = global.display.get_keybinding_action(event.get_key_code(), state & ~shift);
        if (action !== this._action)
            return super.vfunc_key_press_event(event);
        this._disableHover();
        this._showImmediately();
        this._select(state & shift ? this._previous() : this._next());
        return Clutter.EVENT_STOP;
    }

    _keyPressHandler(keysym) {
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        if (keysym !== Clutter.KEY_Left && keysym !== Clutter.KEY_Right)
            return Clutter.EVENT_PROPAGATE;
        this._select(keysym === Clutter.KEY_Right !== rtl ? this._next() : this._previous());
        return Clutter.EVENT_STOP;
    }

    _finish(timestamp) {
        const window = this._items[this._selectedIndex];
        if (window)
            Main.activateWindow(window);
        super._finish(timestamp);
    }
});
