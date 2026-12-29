// SPDX-License-Identifier: GPL-2.0-or-later
// What the command palette can find. Each source is {id, label, items(query), destroy?()}: items() returns
// {id, title, subtitle?, keywords?, icon?, run(), alt?: {label, run}, destructive?, confirm?: {title, body, label},
// refocus?, score?}. The palette ranks them; a source only says what could match. With an empty query a source
// returns only what is worth showing before anybody typed (recent windows, used apps).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

import {calculate} from './calc.js';
import {argvText, cleanCommands, cleanProjects} from './commands.js';
import {fold} from './rank.js';

export const SOURCES = ['apps', 'windows', 'workspaces', 'profiles', 'actions', 'system', 'files', 'calculator', 'clipboard',
    'commands', 'projects'];
const CLIP = /^clip\s(.*)$/is;
export const clipboardQuery = text => CLIP.exec(text)?.[1] ?? null;

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const launchContext = () => global.create_app_launch_context(0, -1);
const say = message => Main.notify('Spaces', message);

// Starts a program from an argument list, without a shell. A missing program is a plain message.
export function spawn(argv, cwd = null) {
    try {
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE});
        if (cwd)
            launcher.set_cwd(cwd);
        launcher.spawnv(argv).wait_async(null, null); // waited for, so it does not stay as a zombie
        return true;
    } catch (e) {
        say(e.matches?.(GLib.SpawnError, GLib.SpawnError.NOENT) || e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)
            ? `“${argv[0]}” was not found. Check the command in Spaces preferences.`
            : `“${argv[0]}” could not be started.`);
        return false;
    }
}

function apps(c) {
    const system = Shell.AppSystem.get_default();
    let items = null;
    system.connectObject('installed-changed', () => (items = null), c);
    const build = () => {
        const list = [];
        for (const info of Gio.AppInfo.get_all()) {
            if (!info.should_show() || !(info instanceof Gio.DesktopAppInfo))
                continue;
            const app = system.lookup_app(info.get_id());
            if (!app)
                continue;
            const keywords = [info.get_generic_name(), ...info.get_keywords?.() ?? []].filter(Boolean).join(' ');
            list.push({
                id: `app:${info.get_id()}`, title: info.get_name(), keywords, icon: info.get_icon(), app,
                get subtitle() { return app.get_n_windows() ? 'Open · switch to' : 'Application'; },
                get alt() { return app.get_n_windows() && app.can_open_new_window() ? {label: 'New window', run: () => app.open_new_window(-1)} : null; },
                run: () => app.activate(),
            });
            for (const action of info.list_actions()) {
                list.push({
                    id: `app:${info.get_id()}:${action}`, title: info.get_action_name(action), subtitle: info.get_name(),
                    keywords: info.get_name(), icon: info.get_icon(), action: true,
                    run: () => info.launch_action(action, launchContext()),
                });
            }
        }
        return list;
    };
    return {
        id: 'apps', label: 'App',
        items(q) {
            items ??= build();
            if (!q) // only what is used, most used first
                return items.filter(i => !i.action && c.boost(i.id) > 0).map(i => ({...i, score: c.boost(i.id)}));
            return q.length > 1 ? items : items.filter(i => !i.action);
        },
        destroy() {
            system.disconnectObject(c);
        },
    };
}

function windows(c) {
    return {
        id: 'windows', label: 'Window',
        items(q) {
            const focus = global.display.focus_window;
            const all = global.display.get_tab_list(Meta.TabList.NORMAL, null).filter(w => !w.skip_taskbar);
            const tracker = Shell.WindowTracker.get_default();
            return (q ? all : all.filter(w => w !== focus).slice(0, 4)).map((w, i) => {
                const app = tracker.get_window_app(w);
                const where = w.is_on_all_workspaces() ? 'All workspaces' : c.workspaces.name(w.get_workspace().index());
                return {
                    id: `win:${w.get_id()}`, title: w.get_title() || app?.get_name() || 'Window', keywords: `${app?.get_name() ?? ''} ${where}`,
                    subtitle: `${app?.get_name() ?? 'Window'} · ${where}`, icon: app?.get_icon(), usage: false,
                    score: q ? undefined : 1000 - i * 10,
                    run: () => Main.activateWindow(w),
                };
            });
        },
    };
}

function workspaces(c) {
    return {
        id: 'workspaces', label: 'Workspace',
        items(q) {
            if (!q)
                return [];
            const ws = c.workspaces;
            const list = [];
            for (let i = 0; i < ws.count; i++) {
                const n = ws.workspace(i).list_windows().filter(w => !w.skip_taskbar && !w.is_on_all_workspaces()).length;
                list.push({
                    id: `ws:${ws.id(i)}`, title: ws.name(i), keywords: 'workspace desktop switch', icon: 'view-grid-symbolic',
                    subtitle: `Workspace ${i + 1} · ${plural(n, 'window')}`,
                    run: () => ws.workspace(i).activate(global.get_current_time()),
                });
            }
            if (ws.active) {
                const here = ws.activeIndex;
                list.push({id: 'ws-new', title: 'New workspace', icon: 'list-add-symbolic', subtitle: 'Add one and go there',
                    run: () => ws.create()});
                list.push({id: 'ws-rename', title: 'Rename workspace', icon: 'document-edit-symbolic', subtitle: ws.name(here),
                    run: () => c.indicator.renameCurrent()});
                if (ws.count > 1) {
                    // GNOME-style dialog from the indicator asks first when the workspace has windows
                    list.push({id: 'ws-delete', title: 'Delete workspace', icon: 'user-trash-symbolic', subtitle: ws.name(here),
                        destructive: true, run: () => c.indicator.deleteCurrent()});
                }
            }
            return list;
        },
    };
}

function profiles(c) {
    return {
        id: 'profiles', label: 'Profile',
        items(q) {
            if (!q)
                return [];
            const list = c.session.profiles().map(p => ({
                id: `profile:${p.id}`, title: p.name, keywords: 'profile restore', icon: 'view-restore-symbolic',
                subtitle: `Restore profile · ${plural(p.windows?.length ?? 0, 'window')}`,
                run: () => c.indicator.restoreLayout(p.id),
            }));
            const current = c.session.profiles().find(p => p.id === c.session.current);
            list.push({id: 'profile-save', title: current ? `Save “${current.name}”` : 'Save profile', keywords: 'profile layout',
                icon: 'document-save-symbolic', subtitle: 'Keep windows and workspaces as they are', run: () => c.indicator.saveLayout()});
            list.push({id: 'profile-save-as', title: 'Save profile as…', keywords: 'profile layout new', icon: 'document-save-as-symbolic',
                subtitle: 'Under a new name', run: () => c.indicator.saveAs()});
            return list;
        },
    };
}

function actions(c) {
    return {
        id: 'actions', label: 'Spaces',
        items(q) {
            if (!q)
                return [];
            const list = [{id: 'spaces-prefs', title: 'Spaces preferences', keywords: 'settings options', icon: 'preferences-system-symbolic',
                subtitle: 'Shortcuts, modules, commands', run: () => c.extension.openPreferences()}];
            for (const key of c.main.settings_schema.list_keys().filter(k => k.startsWith('module-') && k !== 'module-command')) {
                const name = key.slice('module-'.length);
                const on = c.main.get_boolean(key);
                list.push({id: `module:${name}`, title: `Turn ${on ? 'off' : 'on'} ${name[0].toUpperCase()}${name.slice(1)}`,
                    keywords: 'module switch', icon: 'application-x-addon-symbolic', subtitle: `Spaces module · now ${on ? 'on' : 'off'}`,
                    run: () => c.main.set_boolean(key, !on)});
            }
            if (c.history)
                list.push(clearItem(c));
            return list;
        },
    };
}

export function clearItem(c) {
    return {id: 'clip-clear', title: 'Clear clipboard history', keywords: 'clipboard forget delete', icon: 'edit-clear-all-symbolic',
        subtitle: 'Forget everything copied so far', destructive: true,
        confirm: {title: 'Clear clipboard history?', body: 'What was copied is forgotten. Nothing else changes.', label: 'Clear'},
        run: () => c.history.clear()};
}

const SYSTEM = {logout: true, restart: true, 'power-off': true};

function system() {
    let actions;
    return {
        id: 'system', label: 'System',
        items(q) {
            if (!q)
                return [];
            actions ??= SystemActions.getDefault();
            const ids = actions.getMatchingActions(q.split(/\s+/).filter(Boolean));
            // GNOME's own dialogs ask before log out, restart and power off
            return ids.map(id => ({
                id: `sys:${id}`, title: actions.getName(id).replace(/…$/, ''), keywords: id.replace('-', ' '), icon: actions.getIconName(id),
                subtitle: 'System', destructive: !!SYSTEM[id], run: () => actions.activateAction(id),
            }));
        },
    };
}

function calculator() {
    return {
        id: 'calculator', label: 'Calculator',
        items(q) {
            const result = calculate(q);
            if (!result)
                return [];
            return [{
                id: 'calc', title: result.text, subtitle: `${q.trim().replace(/^=\s*/, '')} · Enter copies`, icon: 'accessories-calculator-symbolic',
                score: 5000, usage: false, refocus: true,
                run: () => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, result.text),
            }];
        },
    };
}

function clipboard(c) {
    return {
        id: 'clipboard', label: 'Clipboard',
        items(q) {
            const rest = clipboardQuery(q);
            if (rest === null)
                return [];
            if (!c.history) {
                return [{id: 'clip-off', title: 'Clipboard history is off', subtitle: 'Turn it on in Spaces preferences', score: 3000,
                    icon: 'edit-paste-symbolic', usage: false, run: () => c.extension.openPreferences()}];
            }
            const want = fold(rest.trim());
            const list = c.history.entries.filter(t => !want || fold(t).includes(want)).map((text, i) => ({
                id: `clip:${i}`, title: text.trim().split('\n')[0].slice(0, 120) || '…', subtitle: plural([...text].length, 'character') + ' · Enter copies it again',
                icon: 'edit-paste-symbolic', score: 3000 - i, usage: false, refocus: true,
                run: () => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text),
            }));
            if (c.history.entries.length)
                list.push({...clearItem(c), score: 10});
            return list;
        },
    };
}

function commands(c) {
    return {
        id: 'commands', label: 'Command',
        items(q) {
            if (!q)
                return [];
            return cleanCommands(c.settings.get_value('commands').deepUnpack()).map(({name, argv, ask}, i) => ({
                id: `cmd:${i}:${name}`, title: name, keywords: 'run command', icon: 'utilities-terminal-symbolic',
                subtitle: ask ? 'Own command · asks first' : 'Own command',
                confirm: ask ? {title: `Run “${name}”?`, body: `This starts: ${argvText(argv).slice(0, 300)}`, label: 'Run'} : null,
                run: () => spawn(argv),
            }));
        },
    };
}

function projects(c) {
    return {
        id: 'projects', label: 'Project',
        items(q) {
            if (!q)
                return [];
            const list = [];
            const program = key => (a => (a.length ? a : null))(c.settings.get_strv(key).filter(Boolean));
            const terminal = program('terminal');
            const editor = program('editor');
            for (const [i, {name, path}] of cleanProjects(c.settings.get_value('projects').deepUnpack()).entries()) {
                const open = (how, run) => list.push({id: `project:${i}:${name}:${how}`, title: `${name} · ${how}`, keywords: `${name} project folder ${how}`,
                    subtitle: 'Project folder', icon: 'folder-symbolic', run: () => {
                        if (GLib.file_test(path, GLib.FileTest.IS_DIR))
                            run();
                        else
                            say(`The folder for “${name}” is not there any more. Check it in Spaces preferences.`);
                    }});
                open('Files', () => Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(path).get_uri(), launchContext()));
                if (terminal)
                    open('Terminal', () => spawn(terminal, path));
                if (editor)
                    open('Editor', () => spawn([...editor, path]));
            }
            return list;
        },
    };
}

// c: {main (Spaces settings), settings (own), workspaces, session, indicator, extension, history, boost(id)}
export const makeSources = c => [apps, windows, workspaces, profiles, actions, system, calculator, clipboard, commands, projects]
    .map(make => make(c));
