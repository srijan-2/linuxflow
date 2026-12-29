// SPDX-License-Identifier: GPL-2.0-or-later
// Audio devices (I7): one step to the next sound output or input, with a middle click on the panel's volume
// icon or a shortcut, and the OSD names what it switched to. GNOME's own menus behind the sliders stay as they are
// and are also the list used here, so the order and the names are the ones the user already sees.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Ornament} from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {nextDevice} from './logic.js';

// [indicator, slider] inside GNOME's quick settings; nothing public reaches them
const KINDS = {
    output: {at: ['_volumeOutput', '_output'], icon: '_indicator', key: 'next-output', none: 'No other sound output'},
    input: {at: ['_volumeInput', '_input'], icon: '_indicator', key: 'next-input', none: 'No other sound input'},
};

export class Devices {
    constructor(settings) {
        this._settings = settings;
    }

    enable() {
        const quick = Main.panel.statusArea.quickSettings;
        this._keys = [];
        for (const [kind, {at: [indicator], icon, key}] of Object.entries(KINDS)) {
            quick?.[indicator]?.[icon]?.connectObject('button-press-event', (_a, event) => {
                if (event.get_button() !== Clutter.BUTTON_MIDDLE)
                    return Clutter.EVENT_PROPAGATE;
                this.next(kind);
                return Clutter.EVENT_STOP;
            }, this);
            Main.wm.addKeybinding(key, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW, () => this.next(kind));
            this._keys.push(key);
        }
    }

    disable() {
        this._keys?.forEach(key => Main.wm.removeKeybinding(key));
        this._keys = null;
        const quick = Main.panel.statusArea.quickSettings;
        for (const {at: [indicator], icon} of Object.values(KINDS))
            quick?.[indicator]?.[icon]?.disconnectObject(this);
    }

    // Switch to the device after the active one in GNOME's menu. Returns the new device's name, or null.
    next(kind) {
        const {at: [indicator, slider], none} = KINDS[kind];
        const menu = Main.panel.statusArea.quickSettings?.[indicator]?.[slider]?._deviceItems;
        const devices = [...menu?.values() ?? []].map(item => ({item, active: item._ornament === Ornament.CHECK}));
        const i = nextDevice(devices);
        if (i < 0) {
            Main.osdWindowManager.show(-1, new Gio.ThemedIcon({name: 'audio-card-symbolic'}), none, null);
            return null;
        }
        const {item} = devices[i];
        item.emit('activate', Clutter.get_current_event());
        Main.osdWindowManager.show(-1, item._icon.gicon, item.label.text, null);
        return item.label.text;
    }
}
