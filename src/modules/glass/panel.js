// SPDX-License-Identifier: GPL-2.0-or-later
// The panel is clear while only the wallpaper is behind it, and solid when a window reaches it.
// This only sets the style class; what it looks like is in native.js.
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const CLEAR = 'sp-panel-clear';
const IGNORED = [Meta.WindowType.DESKTOP, Meta.WindowType.DOCK];

export class AdaptivePanel {
    constructor() {
        const queue = () => this._queue();
        global.display.connectObject('window-created', (_, window) => {
            this._follow(window);
            queue();
        }, this);
        global.workspace_manager.connectObject(
            'active-workspace-changed', queue, 'showing-desktop-changed', queue, this);
        Main.layoutManager.connectObject('monitors-changed', queue, this);
        Main.layoutManager.panelBox.connectObject('notify::allocation', queue, this);
        global.display.list_all_windows().forEach(window => this._follow(window));
        this._update();
    }

    destroy() {
        if (this._later)
            global.compositor.get_laters().remove(this._later);
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        Main.layoutManager.panelBox.disconnectObject(this);
        global.display.list_all_windows().forEach(window => window.disconnectObject(this));
        Main.panel.remove_style_class_name(CLEAR);
    }

    _follow(window) {
        const queue = () => this._queue();
        window.connectObject('position-changed', queue, 'size-changed', queue, 'notify::minimized', queue,
            'workspace-changed', queue, 'shown', queue, 'unmanaged', queue, this);
    }

    // a window being dragged reports every step: look once per frame
    _queue() {
        this._later ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._later = 0;
            this._update();
            return false;
        });
    }

    _update() {
        const {x, y, width, height} = Main.layoutManager.panelBox;
        const workspace = global.workspace_manager.get_active_workspace();
        const covered = workspace.list_windows().some(window => {
            if (window.minimized || window.is_hidden() || window.is_override_redirect() || IGNORED.includes(window.window_type))
                return false;
            const rect = window.get_frame_rect();
            return rect.y <= y + height && rect.y + rect.height > y && rect.x < x + width && rect.x + rect.width > x;
        });
        Main.panel[covered ? 'remove_style_class_name' : 'add_style_class_name'](CLEAR);
    }
}
