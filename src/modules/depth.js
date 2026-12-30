// SPDX-License-Identifier: GPL-2.0-or-later
// Wallpapers with depth, light that follows the day, and a wallpaper per workspace.
// GNOME's own background actors stay in charge (menus, round corners, desktop icons, the overview); this module only
// tells each of them what to draw. GNOME's wallpaper settings are read and never written.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GDesktopEnums from 'gi://GDesktopEnums';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WorkspaceGroup} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

import {CURVE, reduced, TIME} from '../ui/motion.js';
import {Backdrop} from './depth/backdrop.js';
import {fromSet, light, uncovered} from './depth/maths.js';
import {Camera, DepthMap, ParallaxEffect} from './depth/parallax.js';
import {DEPTH_CACHE} from './depth/paths.js';
import {Pictures} from './depth/pictures.js';

const NORMAL = ''; // key of the wallpaper chosen in GNOME; every other key is the URI of a picture
const ZOOM = GDesktopEnums.BackgroundStyle.ZOOM;
const DAY = {from: 'day', to: 'day', t: 0};
const COVERED = 0.03; // a monitor counts as covered when windows leave less than this of it

Gio._promisify(Gio.DBusProxy, 'new_for_bus', 'new_for_bus_finish');
Gio._promisify(Gio.File.prototype, 'replace_contents_async', 'replace_contents_finish');

export class Depth {
    constructor(context) {
        this._context = context;
        this._actors = new Map(); // GNOME's background actor -> {container, stock, effect, depth, workspace}
        this._backdrops = new Map(); // key -> Backdrop
        this._depths = new Map(); // folder -> DepthMap, or null while it loads
        this._cards = new Map(); // workspace thumbnail -> actor
        this._contents = new Map(); // file -> Clutter.Image for cards, or null while it loads
        this._retired = []; // Meta.Backgrounds no actor shows any more
        this._fading = new Set();
        this._spare = []; // ParallaxEffects without an actor
        this._light = DAY;
    }

    enable() {
        const group = Main.layoutManager._backgroundGroup;
        const proto = Background.BackgroundManager.prototype;
        if (!group || !proto._createBackgroundActor)
            throw new Error('this GNOME Shell draws its background differently');

        this._cancellable = new Gio.Cancellable();
        this._settings = this._context.settings('depth');
        this._gnome = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._pictures = new Pictures(this._context.extension.dir.get_child('modules').get_child('depth').get_path(),
            () => this._queueSync());
        this._camera = new Camera((monitor, x, y, zoom) => {
            for (const [actor, {effect}] of this._actors) {
                if (effect && actor.content.monitor === monitor)
                    effect.look(x, y, zoom);
            }
        });

        const depth = this;
        this._injections = new InjectionManager();
        this._injections.overrideMethod(proto, '_createBackgroundActor', original => function () {
            const actor = original.call(this);
            depth._adopt(actor, this._container);
            return actor;
        });
        group.get_children().filter(a => a instanceof Meta.BackgroundActor).forEach(a => this._adopt(a, group));

        this._settings.connectObject('changed', () => this._syncLight(), this);
        this._gnome.connectObject('changed', () => this._queueSync(), this);
        this._interface.connectObject('changed::color-scheme', () => this._queueSync(), this);
        global.workspace_manager.connectObject(
            'active-workspace-changed', () => this._sync(),
            'workspace-added', () => this._queueSync(),
            'workspace-removed', () => this._queueSync(),
            'workspaces-reordered', () => this._queueSync(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this._queueSync(), this);

        // what can cover the wallpaper
        global.display.connectObject(
            'restacked', () => this._queueMotion(),
            'grab-op-end', () => this._queueMotion(),
            'workareas-changed', () => this._queueMotion(), this);
        global.window_manager.connectObject(
            'size-changed', () => this._queueMotion(),
            'minimize', () => this._queueMotion(),
            'unminimize', () => this._queueMotion(), this);
        Main.overview.connectObject(
            'showing', () => {
                this._syncMotion();
                this._queueSync();
            },
            'hidden', () => {
                this._dropPainted();
                this._syncMotion();
            }, this);
        this._interface.connectObject('changed::enable-animations', () => this._queueMotion(), this);
        this._watchPower();

        LoginManager.getLoginManager().connectObject('prepare-for-sleep', (_, before) => before || this._syncLight(), this);
        // the panel's clock also ticks when the time was changed; the zone is included in what we compare
        Main.panel.statusArea.dateMenu?._clock?.connectObject('notify::clock', () => {
            if (this._due && Math.abs(this._wall() - this._monotonic() - this._offset) > 5)
                this._syncLight();
        }, this);

        const strip = Main.overview._overview?.controls?._thumbnailsBox;
        if (strip?._thumbnails) {
            this._strip = strip;
            strip._thumbnails.forEach(t => this._addCard(t));
            strip.connectObject('child-added', (_, child) => child.metaWorkspace && this._addCard(child), this);
        }
        this._sync();
    }

    disable() {
        this._cancellable?.cancel();
        this._injections?.clear();
        for (const id of [this._idle, this._motionIdle, this._due].filter(Boolean))
            GLib.source_remove(id);
        this._idle = this._motionIdle = this._due = 0;
        for (const object of [this._settings, this._gnome, this._interface, global.workspace_manager, Main.layoutManager,
            global.display, global.window_manager, Main.overview, LoginManager.getLoginManager(),
            Main.panel.statusArea.dateMenu?._clock, this._strip, this._power])
            object?.disconnectObject(this);
        this._follow(false);
        this._camera?.destroy();
        this._pictures?.destroy();
        [...this._fading].forEach(actor => actor.destroy());
        for (const [actor, entry] of this._actors) {
            actor.disconnectObject(this);
            this._removeEffect(actor);
            actor.content.background = entry.stock;
        }
        this._cards.forEach((card, thumbnail) => {
            thumbnail.disconnectObject(this);
            card.destroy();
        });
        for (const map of [this._actors, this._cards, this._contents, this._depths])
            map.clear();
        this._backdrops.forEach(backdrop => this._retire(backdrop.destroy()));
        this._backdrops.clear();
        this._spare = [];
        this._disposeRetired();
        this._settings = this._gnome = this._interface = this._camera = this._pictures = this._power = this._strip =
            this._injections = null;
        // while locked the lock screen still wants to know; switched off, nobody may use it
        if (!Main.sessionMode.isLocked)
            GLib.unlink(`${DEPTH_CACHE}/current.json`);
        this._written = null;
    }

    // Also for code: uri or a path-less null for GNOME's own wallpaper.
    setWallpaper(workspaceId, uri) {
        const all = this._settings.get_value('wallpapers').deepUnpack();
        const ws = this._context.workspaces;
        const ids = Array.from({length: ws.count}, (_, i) => ws.id(i));
        const kept = Object.entries(all).filter(([id]) => id !== workspaceId && (!ws.active || ids.includes(id)));
        this._settings.set_value('wallpapers', new GLib.Variant('a{ss}',
            Object.fromEntries(uri ? [...kept, [workspaceId, uri]] : kept)));
    }

    // --- which actor shows what ---

    _adopt(actor, container) {
        this._actors.set(actor, {container, stock: actor.content.background, effect: null, depth: null});
        actor.connectObject('destroy', () => {
            this._removeEffect(actor);
            this._actors.delete(actor);
        }, this);
        // the overview says which workspace a background is for only after creating it, but before the next frame
        Promise.resolve().then(() => {
            if (this._actors.has(actor))
                this._dress(actor);
        }).catch(logError);
    }

    // a workspace, null for "none in particular", undefined for backgrounds that are none of our business
    _workspaceOf(actor) {
        const {container} = this._actors.get(actor);
        const active = () => !Meta.prefs_get_workspaces_only_on_primary() || actor.content.monitor === Main.layoutManager.primaryIndex
            ? global.workspace_manager.get_active_workspace() : null;
        if (container === Main.layoutManager._backgroundGroup)
            return active();
        for (let a = container.get_parent(); a; a = a.get_parent()) {
            if (a instanceof WorkspaceGroup)
                return a.workspace;
            if (a.metaWorkspace !== undefined)
                return a.metaWorkspace;
            if (a === Main.layoutManager.screenShieldGroup)
                return undefined;
            if (a === Main.layoutManager.uiGroup) // drawn in front of the desktop to stand in for it, as Flow does
                return active();
        }
        return undefined;
    }

    _keyOf(workspace) {
        // not workspace.index(): Mutter does not survive that for a workspace that is being removed
        const {workspaces} = this._context;
        const index = Array.from({length: workspaces.count}, (_, i) => workspaces.workspace(i)).indexOf(workspace);
        const uri = index < 0 ? null : this._wallpapers[workspaces.id(index)];
        return uri && this._picture(uri).state === 'ready' ? uri : NORMAL;
    }

    _picture(uri) {
        return this._pictures.get(uri, this._settings.get_string('light') === 'grade');
    }

    // the picture GNOME shows, or null if it is not a single picture filling the screen
    get _normal() {
        const dark = this._interface.get_string('color-scheme') === 'prefer-dark';
        const uri = this._gnome.get_string(dark ? 'picture-uri-dark' : 'picture-uri');
        return uri && this._gnome.get_enum('picture-options') === ZOOM ? Gio.File.new_for_commandline_arg(uri).get_uri() : null;
    }

    // the pictures for the times of day, {} when not in use
    get _set() {
        return this._settings.get_string('light') === 'pictures' ? this._settings.get_value('light-pictures').deepUnpack() : {};
    }

    // {pictures: [a, b], phases: [a, b], t} for a key, or null for GNOME's own
    _look(key) {
        const {from, to, t} = this._light;
        let uris = [key, key];
        const phases = this._settings.get_string('light') === 'grade' ? [from, to] : ['day', 'day'];
        if (key === NORMAL) {
            const usable = Object.fromEntries(Object.entries(this._set).filter(([, uri]) => this._picture(uri).state !== 'missing'));
            uris = [from, to].map(phase => fromSet(usable, phase) ?? this._normal);
        }
        const pictures = uris.map(uri => uri && this._picture(uri));
        return pictures.every(p => p?.state === 'ready') ? {pictures, phases, t} : null;
    }

    _sync() {
        const manager = global.workspace_manager;
        const {monitors} = Main.layoutManager;
        this._pictures.screen = `${Math.max(1, ...monitors.map(m => m.width))}x${Math.max(1, ...monitors.map(m => m.height))}`;
        this._wallpapers = this._settings.get_value('wallpapers').deepUnpack();
        if (!this._due)
            this._syncLight(false);

        const active = manager.get_active_workspace_index();
        const all = Array.from({length: manager.n_workspaces}, (_, i) => this._keyOf(manager.get_workspace_by_index(i)));
        const near = new Set([NORMAL, ...all.slice(Math.max(0, active - 1), active + 2)]);
        const keys = new Set([NORMAL, ...all]);
        // unusable ones too: forgotten, they would be tried again and again
        const uris = new Set([...Object.values(this._wallpapers), ...Object.values(this._set), this._normal]);
        const depths = new Set();
        for (const key of keys) {
            const look = this._look(key);
            this._stage(key, look, near.has(key));
            const [a, b] = look?.pictures ?? [];
            if (near.has(key) && a === b && a?.depth)
                depths.add(a.depth);
        }
        this._pictures.keepOnly(uris);
        this._keep(this._backdrops, keys, backdrop => this._retire(backdrop.destroy()));
        this._keep(this._depths, depths);
        depths.forEach(folder => this._loadDepth(folder));

        [...this._actors.keys()].forEach(actor => this._dress(actor));
        this._disposeRetired();
        if (this._strip) {
            // kept between overviews, so that cards never open without their picture
            const files = new Set([...keys].flatMap(key => this._smallFiles(this._look(key) ?? {pictures: [], phases: []})));
            this._keep(this._contents, files);
            files.forEach(file => this._contents.has(file) || this._loadContent(file));
            [...this._cards.keys()].forEach(thumbnail => this._fillCard(thumbnail));
        }
        this._syncMotion();
        this._tellLock(all[active]);
    }

    _keep(map, keys, drop = () => {}) {
        for (const [key, value] of [...map].filter(([k]) => !keys.has(k))) {
            map.delete(key);
            drop(value);
        }
    }

    // Loads what a key needs: the full size near the active workspace, otherwise a small one that is there at once.
    _stage(key, look, full) {
        const plain = key === NORMAL && this._settings.get_string('light') === 'off';
        const backdrop = this._backdrops.get(key);
        if (!look || plain) {
            this._backdrops.delete(key);
            this._retire(backdrop?.destroy());
            return;
        }
        const files = look.pictures.map((picture, i) => {
            // GNOME keeps its own wallpaper in memory anyway
            if (picture.uri === this._normal && look.phases[i] === 'day' && full)
                return picture.original;
            return this._pictures.file(picture, look.phases[i], !full);
        });
        if (!backdrop) {
            this._backdrops.set(key, new Backdrop(old => {
                this._retire(old);
                this._queueSync();
            }, () => {
                look.pictures.forEach(p => (p.state = 'missing'));
                this._queueSync();
            }));
        }
        this._backdrops.get(key).show(files, look.t, ZOOM);
    }

    _dress(actor) {
        const entry = this._actors.get(actor);
        const workspace = this._workspaceOf(actor);
        if (workspace === undefined)
            return;
        const key = this._keyOf(workspace);
        const background = this._backdrops.get(key)?.background ?? entry.stock;
        if (actor.content.background !== background) {
            // the same workspace gets another picture: let it dissolve, like GNOME does
            if (entry.workspace === workspace && entry.container === Main.layoutManager._backgroundGroup)
                this._dissolve(actor);
            actor.content.background = background;
        }
        entry.workspace = workspace;

        // not in the overview: there every step of an animation would need new offscreen textures
        const depth = Main.overview.visible ? null : this._depthOf(key);
        if (depth === entry.depth)
            return;
        this._removeEffect(actor);
        entry.depth = depth;
        if (depth) {
            entry.effect = this._spare.pop() ?? new ParallaxEffect();
            entry.effect.depth = depth;
            actor.add_effect(entry.effect);
            this._camera.show(actor.content.monitor);
        }
    }

    // kept for the next actor: each holds a texture as large as the monitor until JS collects it
    _removeEffect(actor) {
        const {effect} = this._actors.get(actor);
        if (!effect)
            return;
        actor.remove_effect(effect);
        effect.look(0, 0, 1);
        this._spare.push(effect);
        this._actors.get(actor).effect = null;
    }

    _dissolve(actor) {
        const old = new Meta.BackgroundActor({meta_display: global.display, monitor: actor.content.monitor});
        old.content.background = actor.content.background;
        old.set_position(actor.x, actor.y);
        this._fading.add(old);
        old.connect('destroy', () => {
            this._fading.delete(old);
            this._disposeRetired();
        });
        actor.get_parent().insert_child_above(old, actor);
        old.ease({opacity: 0, duration: TIME.slow, mode: CURVE.enter, onComplete: () => old.destroy()});
    }

    // A Meta.Background holds a texture as large as the monitor: free it now, not when JS gets around to it.
    _retire(background) {
        if (background)
            this._retired.push(background);
    }

    _disposeRetired() {
        const shown = new Set([...this._actors.keys(), ...this._fading].map(actor => actor.content?.background));
        this._retired = this._retired.filter(background => {
            if (shown.has(background))
                return true;
            // nothing shows it any more; its texture would otherwise stay until the garbage collector runs
            background.run_dispose();
            return false;
        });
    }

    // The overview may have painted the backgrounds of far workspaces; make them anew, unpainted.
    _dropPainted() {
        const {workspace_manager: manager} = global;
        const active = manager.get_active_workspace_index();
        const near = new Set([NORMAL]);
        for (let i = Math.max(0, active - 1); i <= active + 1 && i < manager.n_workspaces; i++)
            near.add(this._keyOf(manager.get_workspace_by_index(i)));
        this._keep(this._backdrops, near, backdrop => this._retire(backdrop.destroy()));
        this._queueSync();
    }

    // --- depth and movement ---

    _depthOf(key) {
        if (!this._settings.get_boolean('follow-pointer') && !this._settings.get_boolean('drift'))
            return null;
        const look = this._look(key);
        if (!look)
            return null;
        const [a, b] = look.pictures;
        const depth = a === b && a.depth ? this._depths.get(a.depth) : null;
        if (depth || !this._settings.get_boolean('drift'))
            return depth ?? null;
        return this._flat ??= DepthMap.flat();
    }

    _loadDepth(folder) {
        if (this._depths.has(folder))
            return;
        this._depths.set(folder, null);
        DepthMap.load(Gio.File.new_for_path(folder), this._cancellable).then(depth => {
            if (!this._depths.has(folder))
                return;
            this._depths.set(folder, depth);
            this._queueSync();
        }).catch(e => {
            if (!this._cancellable.is_cancelled())
                console.warn(`Spaces: unusable depth data, the wallpaper stays flat: ${e.message}`);
        });
    }

    async _watchPower() {
        try {
            const power = await Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
                'org.freedesktop.UPower', '/org/freedesktop/UPower', 'org.freedesktop.UPower', this._cancellable);
            this._cancellable.set_error_if_cancelled();
            this._power = power;
            this._power.connectObject('g-properties-changed', () => this._queueMotion(), this);
            this._queueMotion();
        } catch {
            // no UPower: never on battery
        }
    }

    _isCovered(index) {
        const active = global.workspace_manager.get_active_workspace();
        const windows = global.get_window_actors().map(actor => actor.meta_window).filter(window =>
            window && !window.minimized && window.showing_on_its_workspace() && window.located_on_workspace(active) &&
            window.window_type !== Meta.WindowType.DESKTOP &&
            !window.customJS_ding); // Ubuntu's desktop icons: a see-through window as large as the screen
        return uncovered(active.get_work_area_for_monitor(index), windows.map(window => window.get_frame_rect())) < COVERED;
    }

    _queueMotion() {
        this._motionIdle ||= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._motionIdle = 0;
            this._syncMotion();
            return GLib.SOURCE_REMOVE;
        });
    }

    _syncMotion() {
        const {monitors} = Main.layoutManager;
        const paused = reduced() || Main.overview.visible ||
            this._settings.get_boolean('pause-on-battery') && !!this._power?.get_cached_property('OnBattery')?.deepUnpack();
        const amplitude = this._settings.get_int('amplitude');
        const still = monitors.map((_, i) => paused || this._isCovered(i));
        const follow = this._settings.get_boolean('follow-pointer');
        this._camera.configure({
            still, follow,
            reach: monitors.map(m => [amplitude / m.width, amplitude * 0.6 / m.height]),
            drift: this._settings.get_boolean('drift'),
        }, reduced() || Main.overview.visible); // a few pixels at once are not seen when the overview starts to move
        this._follow(follow && still.includes(false));
    }

    _follow(on) {
        const tracker = Meta.CursorTracker.get_for_display(global.display);
        if (!on) {
            tracker.disconnectObject(this);
            this._following = false;
        } else if (!this._following) {
            this._following = true;
            const look = () => {
                const [x, y] = global.get_pointer();
                this._camera.point(x / global.stage.width * 2 - 1, y / global.stage.height * 2 - 1);
            };
            tracker.connectObject('position-invalidated', look, this);
            look();
        }
    }

    // --- light over the day ---

    _now() {
        return GLib.DateTime.new_now_local();
    }

    _wall() {
        const now = this._now();
        return now.to_unix() + now.get_utc_offset() / 1e6;
    }

    _monotonic() {
        return GLib.get_monotonic_time() / 1e6;
    }

    _syncLight(sync = true) {
        if (this._due)
            GLib.source_remove(this._due);
        this._due = 0;
        this._light = DAY;
        if (this._settings.get_string('light') !== 'off') {
            const now = this._now();
            this._light = light(now.get_hour() + now.get_minute() / 60 + now.get_seconds() / 3600,
                this._settings.get_double('morning'), this._settings.get_double('evening'));
            this._offset = this._wall() - this._monotonic();
            this._due = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this._light.wait, () => {
                this._due = 0;
                this._syncLight();
                return GLib.SOURCE_REMOVE;
            });
        }
        if (sync)
            this._queueSync();
    }

    _queueSync() {
        this._idle ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._idle = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    // --- cards in the overview ---

    _addCard(thumbnail) {
        if (!thumbnail._viewport || !thumbnail._contents)
            return;
        const card = new Clutter.Actor();
        card.add_child(new Clutter.Actor());
        card.add_child(new Clutter.Actor());
        thumbnail._viewport.insert_child_below(card, thumbnail._contents);
        thumbnail.connectObject('destroy', () => this._cards.delete(thumbnail), this);
        this._cards.set(thumbnail, card);
        if (this._wallpapers)
            this._fillCard(thumbnail);
    }

    _fillCard(thumbnail) {
        const card = this._cards.get(thumbnail);
        const look = this._look(this._keyOf(thumbnail.metaWorkspace));
        card.visible = !!look;
        if (!look)
            return;
        const monitor = Main.layoutManager.primaryMonitor;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        this._smallFiles(look).forEach((file, i) => {
            const layer = card.get_child_at_index(i);
            layer.content = this._contents.get(file) ?? layer.content;
            const [, width, height] = layer.content?.get_preferred_size() ?? [false, 1, 1];
            const scale = Math.max(monitor.width / width, monitor.height / height);
            layer.set_size(width * scale, height * scale);
            layer.set_position(monitor.x - area.x + (monitor.width - width * scale) / 2,
                monitor.y - area.y + (monitor.height - height * scale) / 2);
            layer.opacity = i ? look.t * 255 : 255;
            layer.visible = !i || look.t > 0;
        });
    }

    _smallFiles({pictures, phases}) {
        return pictures.map((picture, i) => this._pictures.file(picture, phases[i], true));
    }

    _loadContent(path) {
        this._contents.set(path, null);
        (async () => {
            const stream = await Gio.File.new_for_path(path).read_async(0, this._cancellable);
            const pixbuf = await GdkPixbuf.Pixbuf.new_from_stream_async(stream, this._cancellable);
            const content = new Clutter.Image();
            content.set_bytes(pixbuf.read_pixel_bytes(), Cogl.PixelFormat.RGB_888, pixbuf.width, pixbuf.height, pixbuf.rowstride);
            if (!this._contents.has(path))
                return;
            this._contents.set(path, content);
            this._queueSync();
        })().catch(e => {
            if (!this._cancellable.is_cancelled())
                console.warn(`Spaces: a card has no wallpaper: ${e.message}`);
        });
    }

    // What the lock screen needs to show the same picture; format in docs/DEPTH.md.
    _tellLock(key) {
        const look = this._look(key);
        const text = JSON.stringify(look ? {
            version: 1,
            picture: look.pictures[0].original,
            files: look.pictures.map((p, i) => look.phases[i] === 'day' ? p.original : this._pictures.file(p, look.phases[i], false)),
            blend: look.t,
            depth: look.pictures[0] === look.pictures[1] ? look.pictures[0].depth : null,
        } : {version: 1});
        if (text === this._written)
            return;
        this._written = text;
        GLib.mkdir_with_parents(DEPTH_CACHE, 0o700);
        Gio.File.new_for_path(`${DEPTH_CACHE}/current.json`).replace_contents_async(new TextEncoder().encode(text), null, false,
            Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, this._cancellable)
            .catch(e => this._cancellable.is_cancelled() || console.warn(`Spaces: ${e.message}`));
    }
}
