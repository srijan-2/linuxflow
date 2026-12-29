// SPDX-License-Identifier: GPL-2.0-or-later
// Saves the open windows as a profile and puts them back. Never closes a window or starts an app that has one.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {cleanName, match, MAX_WINDOWS} from './layout.js';
import {
    allWorkspaces, applyPlace, describe, differences, findPlace, parkWindows, prepareWorkspaces, Screens, userWindows,
} from './placing.js';
import {Store} from './store.js';

const SETTLE = 1500; // ms without new windows before an app's windows are placed
const TIMEOUT = 30000; // ms an app gets to show its windows
const GRACE = 8000; // ms for more windows once every app has shown one; some bring theirs back by themselves
// ms between two apps: starting one holds up the Shell for a moment, and Stop can still stop the rest
const LAUNCH_GAP = 150;
const VERIFY = 600; // ms a window gets to obey before it is checked
const MAX_ASK = 8; // new windows asked of one app; a profile from elsewhere must not open hundreds
// ms after login before an automatic restore, so apps that autostart show up and are not started twice
// shortcut: an autostarted app slower than this is asked to start again; raise it if that happens
const LOGIN_DELAY = 10000;

const isDrawn = window => window.get_frame_rect().width > 0;
const hasApp = id => ({app}) => app?.get_id() === id;

const MARKER = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'spaces-login']);
const PID = `${new Gio.Credentials().get_unix_pid()}`;

export class Session {
    // settings: the main ones and those of the profiles. onChange() follows every change of .entries or .running,
    // onDamaged(path) is told about a profile that could not be read and was set aside.
    constructor(workspaces, settings, own, onChange, onDamaged) {
        this._workspaces = workspaces;
        this._own = own;
        this._onChange = onChange;
        this._store = new Store(settings, own, onDamaged);
        this._screens = new Screens();
        this._timeout = TIMEOUT;
        this._timers = new Set();
        this._parts = new Map(); // name -> {save(), restore(data)}
        this._items = []; // {saved, workspace, window, entry}
        this.entries = []; // {app, workspace (name), status: waiting|exact|partial|failed|stopped, detail}
        this.running = false;
        this.name = ''; // of the profile being restored
        this.parked = null; // {windows, workspace (name)} moved out of the way by the last restore
        // the lasting workspace behind a temporary one (modules/flow/fullscreen.js), and with a window, the one it is
        // shown on (modules/monitors.js); and the other way round
        this.homeOf = workspace => workspace;
        this.placeFor = workspace => workspace;
    }

    destroy() {
        this._onChange = () => {};
        this.stop();
        this._finish(); // also drops a login restore that has not started
        this._store.destroy();
        this._screens.destroy();
    }

    // True until claimLogin(), once per login: not after unlock or re-enable. The marker holds the Shell's process id,
    // because the runtime directory can outlive a logout while another session keeps it open.
    get newLogin() {
        try {
            return new TextDecoder().decode(GLib.file_get_contents(MARKER)[1]) !== PID;
        } catch {
            return true; // first login since boot
        }
    }

    claimLogin() {
        if (this.newLogin)
            GLib.file_set_contents(MARKER, PID);
    }

    // claimed when it starts: the screen may lock before that, and then it is still to do after the unlock
    // shortcut: a lock in the middle of it ends it, to be finished from the menu; resume it when somebody misses that
    restoreAtLogin() {
        // whatever autostarts is not in anybody's way, so nothing is parked
        this._login = this._after(LOGIN_DELAY, () => {
            this.claimLogin();
            this._restore(this._store.login, false);
        });
    }

    // --- profiles

    // [{id, name, savedAt, windows, login}] by name
    profiles() {
        return this._store.list();
    }

    // id of the most recently used profile, or null
    get current() {
        return this._store.current;
    }

    // changed() runs whenever profiles() may have a new answer
    watch(changed) {
        this._store.watch(changed);
    }

    rename(id, name) {
        this._store.rename(id, name);
    }

    duplicate(id, name) {
        return this._store.duplicate(id, name);
    }

    remove(id) {
        this._store.remove(id);
    }

    setLogin(id) {
        this._store.setLogin(id);
    }

    exportTo(id, path) {
        this._store.exportTo(id, path);
    }

    importFrom(path) {
        return this._store.importFrom(path);
    }

    // Something else to keep in every profile. part.save(windows) returns plain JSON data, or undefined for nothing;
    // part.restore(data, windows) gets it back once the windows are placed. windows are the profile's Meta.Windows in
    // the same order both times, with null for one that could not be restored.
    addPart(name, part) {
        this._parts.set(name, part);
    }

    removePart(name) {
        this._parts.delete(name);
    }

    // --- saving

    // Without an id: into the most recently used profile, or into a new one if a name is given.
    // Returns {id, windows, unknown}: unknown ones are recorded but cannot be reopened.
    save(id, name) {
        const open = userWindows().filter(({window}) => isDrawn(window)).slice(0, MAX_WINDOWS);
        if (!open.length)
            return {id: null, windows: 0, unknown: 0};
        const before = this._store.load(id ?? (name ? null : this.current));
        if (id && !before)
            throw new Error('This profile does not exist any more');
        id ??= before ? this.current : GLib.uuid_string_random();

        const ws = this._workspaces;
        const screens = this._screens.list();
        const lasting = allWorkspaces().filter(workspace => this.homeOf(workspace) === workspace);
        const windows = open.map(({window, app}) => ({
            ...describe(window, app, screens), workspace: lasting.indexOf(this.homeOf(window.get_workspace(), window)),
        }));
        this._store.write(id, {
            version: 2,
            name: cleanName(name ?? '') || before?.name || 'My layout',
            savedAt: new Date().toISOString(),
            workspaces: lasting.map(workspace => ({id: ws.id(workspace.index()), name: ws.name(workspace.index())})),
            windows,
            // parts that are off right now keep what they had
            extras: {...before?.extras, ...this._saveParts(open.map(w => w.window))},
        });
        this._store.current = id;
        return {id, windows: windows.length, unknown: windows.filter(w => !this._lookup(w.appId)).length};
    }

    _saveParts(windows) {
        const extras = {};
        for (const [name, part] of this._parts) {
            try {
                extras[name] = part.save(windows);
            } catch (e) {
                logError(e, `Spaces: ${name} could not be saved in the profile`);
            }
        }
        return extras;
    }

    // --- restoring

    // false if there is nothing to restore or a restore is running
    restore(id) {
        return this._restore(id ?? this.current, this._own.get_boolean('park'));
    }

    _restore(id, park) {
        const profile = this.running || !this._workspaces.active || !id ? null : this._store.load(id);
        if (!profile)
            return false;
        // asked for by hand before the one at login: that one is not to come any more, also not after the next unlock
        this._cancel(this._login);
        this.claimLogin();
        const previous = this.current === id ? null : this._store.load(this.current);
        this._store.current = id;

        const targets = prepareWorkspaces(this._workspaces, profile.workspaces);
        this._items = profile.windows.map(saved => {
            const workspace = targets[saved.workspace];
            return {saved, workspace, window: null, entry: {
                // its real name; the one in the file may come from elsewhere
                app: this._lookup(saved.appId)?.get_name() ?? (saved.appName || saved.appId), status: 'waiting', detail: '',
                workspace: this._workspaces.name(workspace.index()),
            }};
        });
        this.entries = this._items.map(i => i.entry);
        this.name = profile.name;
        this.parked = null;
        this._extras = profile.extras;
        this._adoptOpen();
        if (park) {
            const taken = this._items.map(i => i.window);
            const others = userWindows().map(({window}) => window).filter(window => !taken.includes(window));
            this.parked = parkWindows(this._workspaces, others, targets, previous?.name);
        }
        this._start();
        return true;
    }

    // once more for everything that did not work out
    retry() {
        const again = this._items.filter(i => i.entry.status !== 'exact');
        if (this.running || !this._workspaces.active || !again.length)
            return false;
        for (const item of again) {
            item.window = null;
            Object.assign(item.entry, {status: 'waiting', detail: ''});
        }
        this._adoptOpen();
        this._start();
        return true;
    }

    stop() {
        if (!this.running)
            return;
        for (const entry of this.entries) {
            if (entry.status === 'waiting')
                entry.status = 'stopped';
        }
        this._finish();
        this._onChange();
    }

    _start() {
        this.running = true;
        this._asked = new Set(); // apps already asked for new windows
        const open = userWindows(), launch = [];
        for (const [appId, items] of this._waiting()) {
            const app = this._lookup(appId);
            if (open.some(hasApp(appId))) {
                if (!this._askForWindows(app, items.length))
                    this._give(items, 'partial', 'the app is open with fewer windows');
            } else if (!app?.get_app_info()?.should_show()) { // a hidden one is a helper, not something to open
                this._give(items, 'failed', !app && appId && !appId.startsWith('window:')
                    ? 'not installed' : 'this app cannot be reopened');
            } else {
                launch.push(app);
            }
        }

        this._deadline = this._after(this._timeout, () => this._settled(true));
        Shell.WindowTracker.get_default().connectObject('tracked-windows-changed', () => {
            this._cancel(this._settle);
            this._settle = this._after(SETTLE, () => this._settled(false));
        }, this);
        this._launch(launch);
        this._finishIfDone();
        this._onChange();
    }

    _launch([app, ...rest]) {
        // anything but STOPPED: it is up, or on its way up, by itself
        if (app?.get_state() === Shell.AppState.STOPPED) {
            try {
                app.launch(global.get_current_time(), -1, Shell.AppLaunchGpu.APP_PREF);
            } catch (e) {
                this._give(this._waiting().get(app.get_id()) ?? [], 'failed', `could not start: ${e.message}`);
                this._finishIfDone();
                this._onChange();
            }
        }
        if (rest.length)
            this._after(LAUNCH_GAP, () => this._launch(rest));
    }

    _settled(last) {
        this._adoptOpen();
        const open = userWindows();
        for (const [appId, items] of this._waiting()) {
            const some = open.some(hasApp(appId));
            if (last && some)
                this._give(items, 'partial', 'the app opened fewer windows');
            else if (last)
                this._give(items, 'failed', 'no window appeared');
            else if (some)
                this._askForWindows(this._lookup(appId), items.length);
        }
        if (last) {
            this._give(this._items.filter(i => i.entry.status === 'waiting' && !isDrawn(i.window)),
                'failed', 'its window stayed empty');
        } else if ([...this._waiting().keys()].every(appId => open.some(hasApp(appId)))) {
            this._cancel(this._deadline);
            this._deadline = this._after(Math.min(GRACE, this._timeout), () => this._settled(true));
        }
        this._finishIfDone();
        this._onChange();
    }

    // appId -> items that have no window yet
    _waiting() {
        const waiting = new Map();
        for (const item of this._items.filter(i => !i.window && i.entry.status === 'waiting')) {
            const {appId} = item.saved;
            waiting.set(appId, [...waiting.get(appId) ?? [], item]);
        }
        return waiting;
    }

    _give(items, status, detail) {
        items.forEach(({entry}) => Object.assign(entry, {status, detail}));
    }

    _lookup(appId) {
        return Shell.AppSystem.get_default().lookup_app(appId);
    }

    // gives open windows to the entries of their app, each to one
    _adoptOpen() {
        const screens = this._screens.list();
        const taken = new Set(this._items.map(i => i.window));
        const free = userWindows().filter(({window}) => !taken.has(window));
        const all = allWorkspaces(); // one may have been deleted meanwhile
        for (const [appId, items] of this._waiting()) {
            const open = free.filter(hasApp(appId));
            const pairs = match(
                items.map(({saved, workspace}) =>
                    ({...saved, workspace: all.indexOf(workspace), screen: findPlace(saved, screens).monitor})),
                open.map(({window, app}) => ({...describe(window, app, screens), screen: window.get_monitor()})));
            for (const [i, j] of pairs) {
                items[i].window = open[j].window;
                this._place(items[i]);
            }
        }
    }

    // true if the app was, or already had been, asked. New windows are usually empty ones, so this is an option.
    _askForWindows(app, count) {
        if (!this._own.get_boolean('new-windows') || !app?.app_info?.list_actions().includes('new-window'))
            return false;
        if (!this._asked.has(app)) {
            this._asked.add(app);
            for (let i = 0; i < Math.min(count, MAX_ASK); i++)
                app.launch_action('new-window', global.get_current_time(), -1);
        }
        return true;
    }

    // A window that is where it belongs is not touched, so restoring again changes nothing.
    _place(item, tries = 2) {
        const {window, saved, entry} = item;
        const again = left => this._after(VERIFY, () => {
            this._place(item, left);
            this._finishIfDone();
            this._onChange();
        });
        // closed while we waited
        if (!window.get_workspace()) {
            Object.assign(entry, {status: 'failed', detail: 'the window was closed'});
            return;
        }
        // nothing drawn yet: Mutter would still choose a place of its own
        if (!isDrawn(window)) {
            again(tries);
            return;
        }
        const place = findPlace(saved, this._screens.list());
        // a fullscreen window on its temporary workspace is where it belongs
        const right = window.get_monitor() === place.monitor && this.homeOf(window.get_workspace(), window) === item.workspace;
        const workspace = right ? window.get_workspace() : this.placeFor(item.workspace, place.monitor);
        const gone = !allWorkspaces().includes(workspace);
        const off = gone ? ['workspace'] : differences(window, saved, workspace, place);
        if (off.length && !gone && tries) {
            applyPlace(window, saved, workspace, place);
            again(tries - 1);
            return;
        }
        const detail = [
            place.missing ? 'its screen is not connected, so it is on the main one' : '',
            off.length ? `${off.join(', ')} not restored` : '',
        ].filter(Boolean).join('; ');
        Object.assign(entry, {status: detail ? 'partial' : 'exact', detail});
    }

    // --- the end

    _finishIfDone() {
        if (!this.running || this.entries.some(e => e.status === 'waiting'))
            return;
        this._finish();
        const windows = this._items.map(({window}) => window?.get_workspace() ? window : null);
        for (const [name, part] of this._parts) {
            if (this._extras[name] === undefined)
                continue;
            try {
                part.restore(this._extras[name], windows);
            } catch (e) {
                logError(e, `Spaces: ${name} could not be restored from the profile`);
            }
        }
    }

    _finish() {
        this.running = false;
        this._timers.forEach(id => GLib.source_remove(id));
        this._timers.clear();
        this._deadline = this._settle = null;
        Shell.WindowTracker.get_default().disconnectObject(this);
    }

    _after(ms, run) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timers.delete(id);
            run();
            return GLib.SOURCE_REMOVE;
        });
        this._timers.add(id);
        return id;
    }

    _cancel(id) {
        if (this._timers.delete(id))
            GLib.source_remove(id);
    }
}
