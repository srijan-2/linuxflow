// SPDX-License-Identifier: GPL-2.0-or-later
// The saved profiles on disk: ~/.local/share/spaces/profiles/<id>.json. Used by the Shell and by the preferences,
// which are two processes: files are written in one step, and watch() tells either side about the other's changes.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {cleanName, forExport, MAX_FILE, parse, parseImport, uniqueName} from './layout.js';

// When a profile was saved, for people. Empty if nobody can tell: a file may say year 12345, which Date can and GLib cannot.
export const savedText = (iso, format) =>
    Number.isNaN(Date.parse(iso)) ? '' : GLib.DateTime.new_from_unix_local(Date.parse(iso) / 1000)?.format(format) ?? '';

const ID = /^[\w-]{1,64}$/; // also keeps an id from being a path

export class Store {
    // settings: the main ones and those of the profiles. onDamaged(path) is told about files set aside.
    constructor(settings, own, onDamaged = () => {}, base = GLib.build_filenamev([GLib.get_user_data_dir(), 'spaces'])) {
        this._settings = settings;
        this._own = own;
        this._onDamaged = onDamaged;
        this._base = base;
        this._cache = new Map(); // id -> {stamp, profile}
        this._dir = Gio.File.new_for_path(`${base}/profiles`);
        try {
            this._migrate();
        } catch (e) {
            console.warn(`Spaces: the layout of version 0.1 could not be read yet: ${e.message}`);
        }
    }

    destroy() {
        this._monitor?.cancel();
        this._monitor = null;
        this._own.disconnectObject?.(this); // only the Shell has connectObject()
        this._settings.disconnectObject?.(this);
    }

    // changed() runs after every change, by whichever process
    watch(changed) {
        try {
            this._monitor = this._dir.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            this._monitor.connect('changed', (_, file, other, event) => {
                if (event !== Gio.FileMonitorEvent.CHANGED && event !== Gio.FileMonitorEvent.ATTRIBUTE_CHANGED)
                    changed();
            });
        } catch (e) {
            // a user has 128 inotify instances for all programs together; lists are then only as fresh as their opening
            console.warn(`Spaces: changes to profiles cannot be watched: ${e.message}`);
        }
        for (const [settings, key] of [[this._own, 'last'], [this._own, 'login'], [this._settings, 'auto-restore']]) {
            if (settings.connectObject)
                settings.connectObject(`changed::${key}`, changed, this);
            else
                settings.connect(`changed::${key}`, changed);
        }
    }

    path(id) {
        if (!ID.test(id))
            throw new Error('not a profile id');
        return this._dir.get_child(`${id}.json`).get_path();
    }

    // by name; only files that changed since the last call are read
    list() {
        const login = this.login;
        return this._scan().map(([id, {name, savedAt, windows}]) =>
            ({id, name, savedAt, windows: windows.length, login: id === login}))
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    // the most recently used profile, or null
    get current() {
        const all = this._scan();
        const last = this._own.get_string('last');
        if (all.some(([id]) => id === last))
            return last;
        return all.sort(([, a], [, b]) => b.savedAt.localeCompare(a.savedAt))[0]?.[0] ?? null;
    }

    set current(id) {
        this._own.set_string('last', id);
    }

    // null if there is none
    load(id) {
        this._scan();
        return this._cache.get(id)?.profile ?? null;
    }

    // creates or replaces
    write(id, profile) {
        const path = this.path(id);
        GLib.mkdir_with_parents(this._dir.get_path(), 0o700);
        // 0600 because window titles can be private; replace_contents is atomic
        Gio.File.new_for_path(path).replace_contents(JSON.stringify(profile, null, 1), null, false,
            Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        this._cache.delete(id);
        return id;
    }

    rename(id, name) {
        name = cleanName(name);
        if (!name)
            throw new Error('A profile needs a name');
        if (this.list().some(p => p.name === name && p.id !== id))
            throw new Error(`There is already a profile called “${name}”`);
        this.write(id, {...this._get(id), name});
    }

    duplicate(id, name) {
        const profile = this._get(id);
        return this.write(GLib.uuid_string_random(), {...profile, name: this._unique(name || profile.name)});
    }

    remove(id) {
        this._get(id);
        // another profile must not take its place at the next login
        if (this._settings.get_boolean('auto-restore') && this.login === id)
            this.setLogin(null);
        Gio.File.new_for_path(this.path(id)).delete(null);
        this._cache.delete(id);
        if (this._own.get_string('last') === id)
            this._own.reset('last');
    }

    // the profile restored at login, or null
    get login() {
        if (!this._settings.get_boolean('auto-restore'))
            return null;
        // only one that was used, never the newest: the date in an imported file is a stranger's
        const id = this._own.get_string('login') || this._own.get_string('last');
        return this._scan().some(([known]) => known === id) ? id : null;
    }

    // null: none. '': whichever was used last.
    setLogin(id) {
        if (id)
            this._get(id);
        this._own.set_string('login', id ?? '');
        this._settings.set_boolean('auto-restore', id !== null);
    }

    exportTo(id, path) {
        Gio.File.new_for_path(path).replace_contents(JSON.stringify(forExport(this._get(id)), null, 1), null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION, null);
    }

    // throws on anything that is not a profile; returns the new id
    importFrom(path) {
        const file = Gio.File.new_for_path(path);
        const info = file.query_info('standard::type,standard::size', Gio.FileQueryInfoFlags.NONE, null);
        if (info.get_file_type() !== Gio.FileType.REGULAR)
            throw new Error('not a file');
        if (info.get_size() > MAX_FILE)
            throw new Error('the file is too large to be a profile');
        const profile = parseImport(decode(file));
        const name = profile.name || file.get_basename().replace(/\.json$/, '');
        return this.write(GLib.uuid_string_random(), {...profile, name: this._unique(name), savedAt: new Date().toISOString()});
    }

    _get(id) {
        return this.load(id) ?? (() => {
            throw new Error('This profile does not exist any more');
        })();
    }

    _unique(name) {
        return uniqueName(name, this.list().map(p => p.name));
    }

    // [[id, profile]] of every readable file; a damaged one is set aside as .bak
    _scan() {
        const found = [];
        let files;
        try {
            files = this._dir.enumerate_children(
                'standard::name,standard::size,time::modified,time::modified-usec,unix::inode',
                Gio.FileQueryInfoFlags.NONE, null);
        } catch {
            this._cache.clear();
            return found; // no folder yet
        }
        for (const info of files) {
            const [, id] = /^(.*)\.json$/.exec(info.get_name()) ?? [];
            if (!id || !ID.test(id))
                continue;
            const stamp = [info.get_size(), info.get_attribute_as_string('time::modified'),
                info.get_attribute_as_string('time::modified-usec'), info.get_attribute_as_string('unix::inode')].join();
            if (this._cache.get(id)?.stamp !== stamp) {
                this._cache.delete(id);
                const profile = this._read(this._dir.get_child(info.get_name()));
                if (profile)
                    this._cache.set(id, {stamp, profile: {...profile, name: profile.name || 'Profile'}});
            }
            if (this._cache.has(id))
                found.push([id, this._cache.get(id).profile]);
        }
        const ids = new Set(found.map(([id]) => id));
        [...this._cache.keys()].filter(id => !ids.has(id)).forEach(id => this._cache.delete(id));
        return found;
    }

    _read(file) {
        let text;
        try {
            text = decode(file);
        } catch (e) {
            console.warn(`Spaces: a profile could not be read: ${e.message}`);
            return null; // gone or not ours to read, which says nothing about its contents
        }
        try {
            return parse(text);
        } catch (e) {
            const aside = `${file.get_path()}.bak`;
            console.warn(`Spaces: unreadable layout moved to ${aside}: ${e.message}`);
            file.move(Gio.File.new_for_path(aside), Gio.FileCopyFlags.OVERWRITE, null, null);
            this._onDamaged(aside);
            return null;
        }
    }

    // The one layout of Spaces 0.1 becomes the first profile. Its file stays where it is; the profiles folder
    // is the sign that this is done. The fixed id keeps two processes from doing it twice.
    _migrate() {
        const old = Gio.File.new_for_path(`${this._base}/layout.json`);
        if (this._dir.query_exists(null) || !old.query_exists(null))
            return;
        const profile = this._read(old);
        if (profile)
            this.current = this.write('first', {...profile, name: 'My layout'});
    }
}

const decode = file => new TextDecoder().decode(file.load_contents(null)[1]);
