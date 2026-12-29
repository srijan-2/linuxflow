// SPDX-License-Identifier: GPL-2.0-or-later
// What GNOME shows of workspaces, per monitor: its slide, touchpad swipes, the dots and the overview.
// GNOME's own classes do the drawing; they only get the workspaces of the monitor in question.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Workspace} from 'resource:///org/gnome/shell/ui/workspace.js';
import {MonitorGroup, WorkspaceAnimationController} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';
import {WorkspaceSwitcherPopup} from 'resource:///org/gnome/shell/ui/workspaceSwitcherPopup.js';
import {ExtraWorkspaceView, SecondaryMonitorDisplay} from 'resource:///org/gnome/shell/ui/workspacesView.js';

const SLIDE = 250; // ms, like GNOME's own switch on the main monitor

// Switches the main monitor without GNOME's slide, for what nobody is meant to see
export function jump(workspace, time) {
    workspace.activate(time);
    const gnome = Main.wm._workspaceAnimation;
    if (!gnome?._switchData || gnome.gestureActive)
        return;
    gnome.cancelSwitchAnimation();
    gnome._swipeTracker.enabled = true;
    Main.wm._switchWorkspaceDone(); // Mutter waits for this
}

export class View {
    // monitors: {on, isMain(index), shownOn(index), realOn(index, workspace), switchTo(index, workspace, window, animate)}
    constructor(monitors) {
        this._monitors = monitors;
    }

    // Throws if this GNOME Shell is not the one this was made for
    static check() {
        const controller = WorkspaceAnimationController?.prototype;
        if (!controller?._prepareWorkspaceSwitch || !controller._switchWorkspaceBegin || !Main.wm._workspaceAnimation?._swipeTracker ||
            !SecondaryMonitorDisplay?.prototype._updateWorkspacesView || !Workspace?.prototype._isMyWindow)
            throw new Error('This GNOME Shell draws workspaces differently');
    }

    enable() {
        this._injections = new InjectionManager();
        const monitors = this._monitors;
        const controller = WorkspaceAnimationController.prototype;
        const tracker = Main.wm._workspaceAnimation._swipeTracker;

        // GNOME slides all monitors: leave only the main one. On the object, not the class: Motion overrides the class,
        // and of two overrides there the first to go takes the other along.
        Main.wm._workspaceAnimation._prepareWorkspaceSwitch = function (...args) {
            const fresh = !this._switchData;
            controller._prepareWorkspaceSwitch.call(this, ...args);
            if (!fresh || !monitors.on)
                return;
            const {monitors: groups} = this._switchData;
            this._switchData.monitors = groups.filter(group => monitors.isMain(group.index));
            groups.filter(group => !monitors.isMain(group.index)).forEach(group => group.destroy());
        };

        // Swipes on another monitor are ours. GNOME's handlers were bound long ago, so they cannot be overridden;
        // they are held back and called from here for the main monitor.
        this._tracker = tracker;
        for (const signalId of ['begin', 'update', 'end'])
            GObject.signal_handlers_block_matched(tracker, {signalId});
        const gnome = Main.wm._workspaceAnimation;
        this._ids = [
            tracker.connect('begin', (_, index) => {
                const arrive = this._arrive; // the last swipe has not come to rest yet, but it counts, like GNOME's
                this.stop();
                arrive?.();
                if (!monitors.on || monitors.isMain(index))
                    gnome._switchWorkspaceBegin(tracker, index);
                else
                    this._begin(index);
            }),
            tracker.connect('update', (_, progress) => {
                if (this._group)
                    this._group.progress = progress;
                else
                    gnome._switchWorkspaceUpdate(tracker, progress);
            }),
            tracker.connect('end', (_, duration, progress) => {
                if (this._group)
                    this._end(duration, progress);
                else
                    gnome._switchWorkspaceEnd(tracker, duration, progress);
            }),
        ];

        // In the overview another monitor shows the windows it shows outside, without a strip: GNOME's would have
        // the workspaces in their real order.
        this._injections.overrideMethod(SecondaryMonitorDisplay.prototype, '_updateWorkspacesView', original => function () {
            if (!monitors.on) {
                original.call(this);
                return;
            }
            this._workspacesView?.destroy();
            this._workspacesView = new ExtraWorkspaceView(this._monitorIndex, this._overviewAdjustment);
            this._workspacesView._updateWorkspaceMode();
            this.add_child(this._workspacesView);
        });
        this._injections.overrideMethod(SecondaryMonitorDisplay.prototype, '_updateThumbnailVisibility', original => function () {
            if (monitors.on)
                this._thumbnails.visible = false;
            else
                original.call(this);
        });
        this._injections.overrideMethod(Workspace.prototype, '_isMyWindow', original => function (window) {
            return original.call(this, window) && (this.metaWorkspace !== null || !monitors.on ||
                window.located_on_workspace(global.workspace_manager.get_active_workspace()));
        });
    }

    disable() {
        this.stop();
        this._popup?.destroy();
        this._ids?.forEach(id => this._tracker.disconnect(id));
        if (this._ids) {
            for (const signalId of ['begin', 'update', 'end'])
                GObject.signal_handlers_unblock_matched(this._tracker, {signalId});
        }
        this._ids = this._tracker = null;
        delete Main.wm._workspaceAnimation?._prepareWorkspaceSwitch; // ours; the class has GNOME's
        this._injections?.clear();
    }

    // After the windows have moved: from slides out and to slides in, window stays where it is
    slide(index, from, to, window) {
        this.stop();
        if (Main.overview.visible)
            return;
        this._show(index, from.index() < to.index() ? [from, to] : [to, from], window);
        const progress = this._group.progress;
        this._group.progress = this._progressOf(index, from);
        this._ease(progress, SLIDE, () => {});
    }

    stop() {
        if (!this._group)
            return;
        this._group.destroy();
        this._group = this._arrive = null;
        Meta.enable_unredirect_for_display(global.display);
    }

    // GNOME's row of dots, on the monitor it is about
    dots(index, workspace) {
        if (Main.overview.visible)
            return;
        if (!this._popup) {
            this._popup = new WorkspaceSwitcherPopup();
            this._popup.connect('destroy', () => (this._popup = null));
        }
        this._popup.get_constraints()[0].index = index;
        this._popup.display(workspace.index());
    }

    // The overview does not follow windows on other monitors from one workspace to another by itself
    refresh() {
        const views = Main.overview.visible && Main.overview._overview?.controls?._workspacesDisplay?._workspacesViews || [];
        // GNOME 46 keeps the view of a monitor that is unplugged meanwhile
        const plugged = Main.layoutManager.monitors.length;
        views.filter((view, i) => i < plugged && view instanceof SecondaryMonitorDisplay).forEach(view => {
            view._updateWorkspacesView();
            view._updateThumbnailVisibility();
        });
    }

    _show(index, workspaces, window = null) {
        this._group = new MonitorGroup(Main.layoutManager.monitors[index],
            workspaces.map(workspace => this._monitors.realOn(index, workspace).index()), window);
        // it only knows the windows it was made with, and trips over any that turn up later
        [...this._group.get_children(), ...this._group._workspaceGroups].forEach(part => global.display.disconnectObject(part));
        Main.uiGroup.insert_child_above(this._group, global.window_group);
        Meta.disable_unredirect_for_display(global.display);
    }

    _progressOf(index, workspace) {
        return this._group.getWorkspaceProgress(this._monitors.realOn(index, workspace));
    }

    _ease(progress, duration, done) {
        this._group.ease_property('progress', progress, {
            duration, mode: Clutter.AnimationMode.EASE_OUT_CUBIC, onComplete: () => {
                done();
                this.stop();
            },
        });
    }

    _begin(index) {
        const manager = global.workspace_manager;
        const all = Array.from({length: manager.n_workspaces}, (_, i) => manager.get_workspace_by_index(i));
        this._swipe = {index, all};
        this._show(index, all);
        const at = this._group.progress;
        this._tracker.orientation = manager.layout_rows === -1 ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL;
        this._tracker.confirmSwipe(this._group.baseDistance, this._group.getSnapPoints(), at, at);
    }

    _end(duration, progress) {
        const {index, all} = this._swipe;
        const points = this._group.getSnapPoints();
        const target = points.reduce((best, p, i) => Math.abs(p - progress) < Math.abs(points[best] - progress) ? i : best, 0);
        this._arrive = () => this._monitors.switchTo(index, all[target], null, false);
        this._ease(points[target], duration, this._arrive);
    }
}
