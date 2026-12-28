// SPDX-License-Identifier: GPL-2.0-or-later
// Reads how windows and workspaces are arranged, and puts them back that way.
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {assign, findScreen, fromFraction, isUnnamed, MAX_WORKSPACES, toFraction} from './layout.js';

// Which screen is which. Only Mutter's D-Bus interface tells who made a monitor, so that is read ahead.
export class Screens {
    constructor() {
        this._known = []; // [connector, vendor, product, serial]
        this._cancellable = new Gio.Cancellable();
        global.backend.get_monitor_manager().connectObject('monitors-changed', () => this._read(), this);
        this._read();
    }

    destroy() {
        this._cancellable.cancel();
        global.backend.get_monitor_manager().disconnectObject(this);
    }

    list() {
        const primary = global.display.get_primary_monitor();
        const manager = global.backend.get_monitor_manager();
        const names = new Map(this._known.map(known => [manager.get_monitor_for_connector(known[0]), known]));
        return Array.from({length: global.display.get_n_monitors()}, (_, index) => {
            const [connector = '', vendor = '', product = '', serial = ''] = names.get(index) ?? [];
            return {index, connector, vendor, product, serial, primary: index === primary};
        });
    }

    _read() {
        Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
            'org.gnome.Mutter.DisplayConfig', 'GetCurrentState', null, null, Gio.DBusCallFlags.NONE, -1,
            this._cancellable, (bus, result) => {
                try {
                    this._known = bus.call_finish(result).deepUnpack()[1].map(([names]) => names);
                } catch (e) {
                    if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.warn(`Spaces: monitors cannot be told apart: ${e.message}`);
                }
            });
    }
}

// the user's windows, oldest first
export function userWindows() {
    const tracker = Shell.WindowTracker.get_default();
    return global.display.list_all_windows()
        .filter(w => w.window_type === Meta.WindowType.NORMAL && !w.skip_taskbar)
        .sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence())
        .map(window => ({window, app: tracker.get_window_app(window)}));
}

// Mutter can keep the other screens out of the workspaces: a window there is on all of them, without being sticky.
const isShared = monitor => Meta.prefs_get_workspaces_only_on_primary() &&
    monitor !== global.display.get_primary_monitor();

export function describe(window, app, screens) {
    const monitor = window.get_monitor();
    const {index, ...screen} = screens.find(s => s.index === monitor) ?? {};
    return {
        appId: app?.get_id() ?? '',
        appName: app?.get_name() ?? window.get_wm_class() ?? 'Unknown app',
        wmClass: window.get_wm_class() ?? '',
        title: window.title ?? '',
        workspace: window.get_workspace().index(),
        rect: toFraction(window.get_frame_rect(), window.get_work_area_current_monitor()),
        maximized: window.get_maximized(),
        fullscreen: window.is_fullscreen(),
        minimized: window.minimized,
        sticky: window.is_on_all_workspaces() && !isShared(monitor),
        monitor: index === undefined ? null : screen,
    };
}

// {monitor, rect, missing}; missing: the screen it was on is not there
export function findPlace(saved, screens) {
    const {screen, missing} = findScreen(saved.monitor, screens);
    const area = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(screen.index);
    return {monitor: screen.index, missing, rect: fromFraction(saved.rect, area)};
}

// what is not as saved, in words
export function differences(window, saved, workspace, place) {
    const off = [];
    const away = window.get_monitor() !== place.monitor;
    if (away)
        off.push('screen');
    if (!isShared(window.get_monitor()) &&
        (saved.sticky !== window.is_on_all_workspaces() || !saved.sticky && window.get_workspace() !== workspace))
        off.push('workspace');
    if (window.get_maximized() !== saved.maximized || window.is_fullscreen() !== saved.fullscreen ||
        window.minimized !== saved.minimized)
        off.push('window state');
    // a maximised or fullscreen window has no rectangle of its own to check
    if (!away && saved.maximized !== Meta.MaximizeFlags.BOTH && !saved.fullscreen) {
        const now = window.get_frame_rect(), {rect} = place;
        if (Math.abs(now.x - rect.x) > 2 || Math.abs(now.y - rect.y) > 2)
            off.push('position');
        if (Math.abs(now.width - rect.width) > 2 || Math.abs(now.height - rect.height) > 2)
            off.push('size');
    }
    return off;
}

export function applyPlace(window, saved, workspace, {monitor, rect}) {
    if (window.minimized)
        window.unminimize();
    if (window.is_fullscreen())
        window.unmake_fullscreen();
    if (window.get_maximized())
        window.unmaximize(Meta.MaximizeFlags.BOTH);
    // before the workspace: a window that comes from another screen lands on the active one
    if (window.get_monitor() !== monitor)
        window.move_to_monitor(monitor);
    if (saved.sticky) {
        window.stick();
    } else {
        window.unstick();
        window.change_workspace(workspace);
    }
    window.move_resize_frame(true, rect.x, rect.y, rect.width, rect.height);
    if (saved.maximized)
        window.maximize(saved.maximized);
    if (saved.fullscreen)
        window.make_fullscreen();
    if (saved.minimized)
        window.minimize();
}

export const allWorkspaces = () => Array.from({length: global.workspace_manager.n_workspaces},
    (_, i) => global.workspace_manager.get_workspace_by_index(i));

// the last one once Mutter's limit is reached
function append() {
    if (allWorkspaces().length < MAX_WORKSPACES)
        global.workspace_manager.append_new_workspace(false, global.get_current_time());
    return allWorkspaces().at(-1);
}

// The Meta.Workspace for each saved one, created and named as needed. ws: the Workspaces object.
export function prepareWorkspaces(ws, saved) {
    const current = allWorkspaces();
    const targets = assign(saved, current.map((_, i) => ({id: ws.id(i), name: ws.name(i)})))
        .map(target => current[target] ?? append());
    targets.forEach((workspace, i) => {
        const {name} = saved[i];
        if (!isUnnamed(name) && ws.name(workspace.index()) !== name)
            ws.rename(workspace, name);
    });
    return targets;
}

// Moves those of the windows that are on a workspace in use to one named after the profile before.
// The rest is out of the way already, which also makes a second restore a no-op.
// Returns {windows, workspace (name)}, or null if nothing moved.
export function parkWindows(ws, windows, used, previous) {
    const others = windows.filter(w => !w.is_on_all_workspaces() && used.includes(w.get_workspace()));
    if (!others.length)
        return null;
    const names = used.map(workspace => ws.name(workspace.index()));
    const name = [previous, 'Other'].find(n => n && !names.includes(n)) ?? 'Other windows';
    let place = allWorkspaces().find(w => ws.name(w.index()) === name);
    if (!place) {
        place = append();
        if (used.includes(place))
            return null; // no room for another workspace
        ws.rename(place, name);
    }
    others.forEach(window => window.change_workspace(place));
    return {windows: others.length, workspace: name};
}
