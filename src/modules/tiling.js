// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling: windows side by side, and groups of windows that act as one. While Tiling Assistant runs only the second.
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Toast} from './flow/toast.js';
import {Chooser} from './tiling/chooser.js';
import {DragTargets} from './tiling/drag.js';
import {TARGETS} from './tiling/geometry.js';
import {titleOf} from './tiling/preview.js';
import {SharedEdges} from './tiling/resize.js';
import {Rival} from './tiling/rival.js';
import {Switcher} from './tiling/switcher.js';
import {giveBack, giveEdgeTiling, takeEdgeTiling} from './tiling/taken.js';
import {Tiles} from './tiling/tiles.js';

const {NORMAL, POPUP} = Shell.ActionMode;

export class Tiling {
    static giveBack(context) {
        giveBack(context.settings('tiling'));
    }

    constructor(context) {
        this._context = context;
        this._keys = new Set();
        this._native = new Set();
    }

    enable() {
        const {session, theme} = this._context;
        const settings = this._settings = this._context.settings('tiling');
        this._toast = new Toast();
        this._tiles = new Tiles(settings, session, () => {
            this._edges?.update();
            this._chooser?.refresh();
        });
        this._tiles.enable();
        this._chooser = new Chooser(this._tiles, theme);
        this._rival = new Rival(settings, () => this._sync());
        this._rival.enable();
        this._tiles.recall(!this._rival.running);
        this._sync();
        settings.connectObject('changed::edge-targets', () => this._sync(), this);

        this._bind('group-window', () => this._group());
        this._switchAction = this._bind('switch-here', (_, window, binding) => this._switch(binding));
        session.addPart('tiling', {
            save: windows => this._tiles.save(windows),
            restore: (data, windows) => this._tiles.restore(data, windows, !this._rival.running),
        });
    }

    disable() {
        // the user turned this, or Spaces, off; the screen lock is neither
        const {extension} = this._context;
        const gone = !extension.getSettings().get_boolean('module-tiling') || !Main.extensionManager.lookup(extension.uuid)?.enabled;
        this._context.session.removePart('tiling');
        this._settings?.disconnectObject(this);
        [...this._keys].forEach(name => this._unbind(name));
        this._switcher?.destroy();
        this._stopTiling();
        this._chooser?.destroy();
        if (gone)
            this._tiles?.forget();
        else // the screen is locked, or GNOME restarts all extensions because another one was turned off
            this._tiles?.remember();
        this._tiles?.disable();
        this._toast?.destroy();
        this._rival?.disable(gone);
        this._tiles = this._chooser = this._rival = this._toast = null;
    }

    // Everything that acts on windows by itself runs only while nobody else tiles.
    _sync() {
        const ours = !this._rival.running;
        if (ours !== !!this._edges) {
            if (ours) {
                this._startTiling();
            } else {
                this._stopTiling();
                this._chooser.close();
                this._tiles.release();
            }
        }
        const drag = ours && this._settings.get_boolean('edge-targets');
        if (drag === !!this._drag)
            return;
        if (drag) {
            this._drag = new DragTargets(this._tiles, window => this._offer(window));
            this._drag.enable();
            takeEdgeTiling(this._settings);
        } else {
            this._stopDragging();
        }
    }

    _startTiling() {
        this._edges = new SharedEdges(this._tiles);
        this._edges.enable();
        this._edges.update();
        for (const name of Object.keys(TARGETS).filter(n => n !== 'left' && n !== 'right'))
            this._bind(`tile-${name}`, () => this._toggle(name));
        this._bind('center-window', () => this._center());
        // Super+Left, Right and Down are GNOME's: the keys stay, and mean what they meant, with our tiles
        this._takeNative('toggle-tiled-left', () => this._toggle('left'));
        this._takeNative('toggle-tiled-right', () => this._toggle('right'));
        this._takeNative('unmaximize', window => {
            if (window?.get_maximized())
                window.unmaximize(Meta.MaximizeFlags.BOTH);
            else if (window)
                this._tiles.untile(window);
        });
    }

    _stopTiling() {
        this._stopDragging();
        this._edges?.disable();
        this._edges = null;
        for (const name of this._native) {
            Meta.keybindings_set_custom_handler(name, null);
            Main.wm.allowKeybinding(name, NORMAL);
        }
        this._native.clear();
        [...this._keys].filter(n => n.startsWith('tile-') || n === 'center-window').forEach(name => this._unbind(name));
    }

    _stopDragging() {
        this._drag?.disable();
        this._drag = null;
        if (this._settings)
            giveEdgeTiling(this._settings);
    }

    // --- shortcuts

    _bind(name, handler) {
        this._keys.add(name);
        return Main.wm.addKeybinding(name, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, NORMAL | POPUP,
            (...args) => {
                // the chooser is in nobody's way; any other menu is
                if (Main.actionMode === NORMAL || this._chooser.open) {
                    this._chooser.close();
                    handler(...args);
                }
            });
    }

    _unbind(name) {
        Main.wm.removeKeybinding(name);
        this._keys.delete(name);
    }

    _takeNative(name, handler) {
        this._native.add(name);
        Main.wm.setCustomKeybindingHandler(name, NORMAL | POPUP, () => {
            if (Main.actionMode === NORMAL || this._chooser.open) {
                this._chooser.close();
                handler(global.display.focus_window);
            }
        });
    }

    // Again on the same place: back to where it was, like GNOME's own.
    _toggle(name) {
        const window = global.display.focus_window;
        if (!window)
            return;
        if (this._tiles.isShown(window) && this._tiles.get(window).name === name) {
            this._tiles.untile(window);
        } else if (this._tiles.tile(window, this._tiles.edgesFor(window, name), {name})) {
            this._offer(window);
        } else if (!window.is_fullscreen()) {
            this._toast.show('dialog-information-symbolic', 'This window cannot be resized');
        }
    }

    _center() {
        const window = global.display.focus_window;
        if (!this._tiles.canTile(window) && !window?.allows_move())
            return;
        if (window.get_maximized())
            window.unmaximize(Meta.MaximizeFlags.BOTH);
        const {width, height} = this._tiles.get(window)?.before ?? this._tiles.normal(window);
        const area = this._tiles.area(window);
        const rect = {
            x: Math.max(area.x, Math.round(area.x + (area.width - width) / 2)),
            y: Math.max(area.y, Math.round(area.y + (area.height - height) / 2)), width, height,
        };
        if (this._tiles.get(window)) {
            this._tiles.untile(window, rect);
            return;
        }
        this._tiles.glide.expect(window);
        window.move_frame(true, rect.x, rect.y);
    }

    _offer(window) {
        if (this._settings.get_boolean('side-by-side'))
            this._chooser.offer(window);
    }

    // The window and the one used before it, or its group. In a group already: out of it.
    _group() {
        const window = global.display.focus_window;
        const recent = global.display.get_tab_list(Meta.TabList.NORMAL, global.workspace_manager.get_active_workspace())
            .filter(w => !w.minimized && !w.skip_taskbar);
        const say = text => this._toast.show('view-paged-symbolic', text);
        if (!this._settings.get_boolean('groups')) {
            say('Window groups are turned off');
        } else if (window && this._tiles.group(window)) {
            this._tiles.leaveGroup(window);
            say(`${titleOf(window)} is on its own again`);
        } else if (recent[0] !== window || recent.length < 2) {
            say('Grouping needs two windows');
        } else {
            this._tiles.join(window, recent[1]);
            const count = this._tiles.group(window).size;
            say(count > 2 ? `${count} windows are now one group` : `Grouped with ${titleOf(recent[1])}`);
            window.raise();
        }
    }

    _switch(binding) {
        const group = this._tiles.group(global.display.focus_window);
        const windows = global.display.get_tab_list(Meta.TabList.NORMAL, global.workspace_manager.get_active_workspace())
            .filter(w => !group || group.has(w));
        if (!windows.length)
            return;
        this._switcher?.destroy();
        const switcher = this._switcher = new Switcher(windows, this._switchAction);
        switcher.connect('destroy', () => {
            if (this._switcher === switcher)
                this._switcher = null;
        });
        if (!switcher.show(false, binding.get_name(), binding.get_mask()))
            switcher.destroy();
    }
}
