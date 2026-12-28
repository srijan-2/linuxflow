// SPDX-License-Identifier: GPL-2.0-or-later
// The user's own commands and project folders as they are saved in the settings. Shared with the preferences
// window. A command is an argument list, never a shell string.
import GLib from 'gi://GLib';

const MAX_ARGS = 64;

// "code --new-window" -> ['code', '--new-window']; null when empty or not valid shell quoting.
// Quoting is only a way to type the list: nothing is ever run through a shell.
export function parseArgv(text) {
    try {
        const [ok, argv] = GLib.shell_parse_argv(text);
        return ok && argv.length && argv.length <= MAX_ARGS && argv[0] ? argv : null;
    } catch (e) {
        return null;
    }
}

export const argvText = argv => argv.map(a => /^[\w@%+=:,./-]+$/.test(a) ? a : GLib.shell_quote(a)).join(' ');

const text = v => typeof v === 'string' && v.trim() ? v.trim() : null;
const list = v => Array.isArray(v) && v.length && v.length <= MAX_ARGS && v.every(a => typeof a === 'string') && v[0];

// [name, argv, ask] as stored (a(sasb)) -> [{name, argv, ask}], leaving out what cannot be run
export const cleanCommands = raw => (Array.isArray(raw) ? raw : []).flatMap(item =>
    Array.isArray(item) && text(item[0]) && list(item[1]) ? [{name: text(item[0]), argv: item[1], ask: !!item[2]}] : []);

// [name, path] as stored (a(ss)) -> [{name, path}] with absolute paths only
export const cleanProjects = raw => (Array.isArray(raw) ? raw : []).flatMap(item =>
    Array.isArray(item) && text(item[0]) && text(item[1])?.startsWith('/') ? [{name: text(item[0]), path: text(item[1])}] : []);
