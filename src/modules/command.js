// SPDX-License-Identifier: GPL-2.0-or-later
// Command: one keyboard-first palette for apps, windows, workspaces, profiles, actions, files, a calculator,
// a clipboard history and the user's own commands.
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {History} from './command/clipboard.js';
import {Palette} from './command/palette.js';
import {boost, bump, rank} from './command/rank.js';
import {RemoteSearch} from './command/search.js';
import {clipboardQuery, makeSources} from './command/sources.js';

const KEYS = {'command-open': '', 'command-clipboard': 'clip '};
const now = () => Math.floor(GLib.get_real_time() / 1e6);

export class Command {
    constructor(context) {
        this._context = context;
    }

    enable() {
        const c = this._context;
        this._settings = c.settings('command');
        this._main = c.extension.getSettings();
        this._usage = this._loadUsage();
        this._search = new RemoteSearch();
        this._env = {
            main: this._main, settings: this._settings, workspaces: c.workspaces, session: c.session, indicator: c.indicator,
            extension: c.extension, history: null, boost: id => boost(this._usage, id, now()),
        };
        this._sources = makeSources(this._env);
        this._palette = new Palette(c.theme, {
            query: text => this._query(text),
            remote: (text, add) => this._remote(text, add),
            cancel: () => this._search.cancel(),
            activate: (item, alt) => this._activate(item, alt),
        });
        this._settings.connectObject('changed::clipboard-history', () => this._history(), this);
        this._history();
        this._keys = [];
        for (const [name, text] of Object.entries(KEYS)) {
            Main.wm.addKeybinding(name, this._settings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, Shell.ActionMode.NORMAL, () => {
                try {
                    this._search.load();
                    this._palette.open(text);
                } catch (e) {
                    logError(e, 'Spaces: command could not open');
                }
            });
            this._keys.push(name);
        }
    }

    disable() {
        this._keys?.forEach(name => Main.wm.removeKeybinding(name));
        this._settings?.disconnectObject(this);
        this._palette?.destroy();
        this._search?.destroy();
        this._sources?.forEach(s => s.destroy?.());
        this._env?.history?.destroy();
        this._keys = this._settings = this._main = this._usage = this._search = this._env = this._sources = this._palette = null;
    }

    _history() {
        const on = this._settings.get_boolean('clipboard-history');
        if (on && !this._env.history) {
            this._env.history = new History();
        } else if (!on) {
            this._env.history?.destroy(); // forgets everything
            this._env.history = null;
        }
    }

    _query(text) {
        const off = this._settings.get_strv('off');
        const clip = clipboardQuery(text) !== null;
        const items = [];
        for (const source of this._sources) {
            if (off.includes(source.id) || (clip && source.id !== 'clipboard'))
                continue;
            try {
                for (const item of source.items(clip ? text : text.trim()))
                    items.push(item.source ? item : Object.assign(item, {source: source.label}));
            } catch (e) {
                console.warn(`Spaces: command source ${source.id} failed: ${e.message}`);
            }
        }
        return rank(items, text.trim(), this._usage, now());
    }

    _remote(text, add) {
        const q = text.trim();
        if (q.length < 2 || clipboardQuery(text) !== null || q.startsWith('=') || this._settings.get_strv('off').includes('files'))
            this._search.cancel();
        else
            this._search.query(q, items => add(items));
    }

    _activate(item, alt) {
        try {
            if (item.usage !== false && !alt) {
                bump(this._usage, item.id, now());
                this._saveUsage();
            }
            (alt ? item.alt : item).run();
        } catch (e) {
            console.warn(`Spaces: command could not run a result (${e.name})`); // the message may hold a path or a name
            Main.notifyError('Spaces', 'That could not be done.');
        }
    }

    _loadUsage() {
        const usage = {};
        for (const [id, score, at] of this._settings.get_value('usage').deepUnpack()) {
            if (typeof id === 'string' && id.length < 200 && Number.isFinite(score) && score > 0)
                usage[id] = [score, Number(at)];
        }
        return usage;
    }

    _saveUsage() {
        this._settings.set_value('usage', new GLib.Variant('a(sdx)', Object.entries(this._usage).map(([id, [score, at]]) => [id, score, at])));
    }
}
