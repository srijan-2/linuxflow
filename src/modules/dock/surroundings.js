// SPDX-License-Identifier: GPL-2.0-or-later
// What goes on around the dock: windows that need its space, and the pointer pushing against the screen edge.
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {PressureBarrier} from 'resource:///org/gnome/shell/ui/layout.js';

const IGNORED = [Meta.WindowType.DESKTOP, Meta.WindowType.DOCK];
const PRESSURE = 100, TIMEOUT = 1000; // px and ms, the same push as for GNOME's hot corner

export class Windows {
    // moved: a window may have come or gone. changed: a window is on another workspace
    constructor(moved, changed) {
        const follow = window => window.connectObject(
            'position-changed', moved, 'size-changed', moved, 'notify::minimized', moved, 'shown', moved,
            'unmanaged', moved, 'workspace-changed', () => {
                moved();
                changed();
            }, this);
        global.display.connectObject('window-created', (_, window) => follow(window), this);
        global.workspace_manager.connectObject('showing-desktop-changed', moved, this);
        global.display.list_all_windows().forEach(follow);
    }

    destroy() {
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        global.display.list_all_windows().forEach(window => window.disconnectObject(this));
    }

    cover({x, y, width, height}) {
        return global.workspace_manager.get_active_workspace().list_windows().some(window => {
            if (window.minimized || window.is_hidden() || window.is_override_redirect() || IGNORED.includes(window.window_type) ||
                window.skip_taskbar && !window.get_transient_for()) // desktop icons (ding) are such a window
                return false;
            const r = window.get_frame_rect();
            return r.x < x + width && r.x + r.width > x && r.y < y + height && r.y + r.height > y;
        });
    }
}

// A push against the edge. Pointers that jump (pen, virtual machine) cannot push; Ctrl+Alt+Tab works for everybody.
export class Edge {
    // line: {x1, y1, x2, y2, directions}, the directions being those that stay open
    constructor(line, pushed) {
        this._pressure = new PressureBarrier(PRESSURE, TIMEOUT, Shell.ActionMode.NORMAL);
        // not while something is being dragged. (event.grabbed does not tell: on Wayland it is always true.)
        this._pressure.setEventFilter(() => global.get_pointer()[2] & Clutter.ModifierType.BUTTON1_MASK);
        this._pressure.connect('trigger', pushed);
        this._barrier = new Meta.Barrier({backend: global.backend, ...line});
        this._pressure.addBarrier(this._barrier);
    }

    destroy() {
        this._pressure.destroy();
        this._barrier.destroy();
    }
}
