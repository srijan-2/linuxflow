import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import {assign, findScreen, forExport, fromFraction, match, parse, parseImport, toFraction, uniqueName} from '../src/layout.js';
import {savedText, Store} from '../src/store.js';

let failed = 0;
const check = (name, actual, expected = true) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` got ${JSON.stringify(actual)}`}`);
    failed += !ok;
};
const fails = run => {
    try {
        run();
        return false;
    } catch {
        return true;
    }
};

// --- places
const area = {x: 0, y: 32, width: 1920, height: 1048};
const rect = {x: 960, y: 32, width: 960, height: 1048};
check('rectangle round trip', fromFraction(toFraction(rect, area), area), rect);
check('scales to a smaller screen', fromFraction(toFraction(rect, area), {x: 0, y: 32, width: 1280, height: 688}),
    {x: 640, y: 32, width: 640, height: 688});
check('off-screen is pulled back', fromFraction({x: 0.9, y: -1, w: 0.5, h: 2}, area),
    {x: 960, y: 32, width: 960, height: 1048});

// --- matching
const w = (title, wmClass = 'c', workspace = 0, x) => ({title, wmClass, workspace, ...x !== undefined && {rect: {x, y: 0, w: 0.5, h: 1}}});
check('titles win', [...match([w('a'), w('b')], [w('b'), w('a')])], [[0, 1], [1, 0]]);
check('fewer open than saved', [...match([w('a'), w('b')], [w('b')])], [[1, 0]]);
check('same titles: stay on their workspace', [...match([w('t', 'c', 1), w('t', 'c', 0)], [w('t', 'c', 0), w('t', 'c', 1)])],
    [[0, 1], [1, 0]]);
check('same titles and workspace: whoever is in place stays',
    [...match([w('t', 'c', 0, 0), w('t', 'c', 0, 0.5)], [w('t', 'c', 0, 0.5), w('t', 'c', 0, 0)])], [[0, 1], [1, 0]]);
check('no title is not a matching title',
    [...match([w('', 'c', 0), w('', 'c', 1)], [w('', 'c', 1), w('', 'c', 0)])], [[0, 1], [1, 0]]);

const ws = (id, name = '') => ({id, name});
check('by id after reorder', assign([ws('a'), ws('b')], [ws('b'), ws('a')]), [1, 0]);
check('by name, then position, then new', assign([ws('x', 'Web'), ws('y'), ws('z', 'Mail')], [ws('p'), ws('q', 'Web')]),
    [1, 2, 3]);
check('position when free', assign([ws('x'), ws('y')], [ws('p'), ws('q')]), [0, 1]);
check('a named workspace is not taken over by position', assign([ws('', 'Games')], [ws('p', 'Code')]), [1]);
check('an unnamed one is', assign([ws('', 'Games')], [ws('p', 'Workspace 1')]), [0]);

const screen = (index, connector, serial, primary = false) => ({index, connector, vendor: 'V', product: 'P', serial, primary});
const [laptop, desk] = [screen(0, 'eDP-1', '1', true), screen(1, 'DP-1', '2')];
const where = (saved, screens) => {
    const {screen: s, missing} = findScreen(saved, screens);
    return [s.index, missing];
};
check('screen: same one', where(desk, [laptop, desk]), [1, false]);
check('screen: same one on another connector', where(desk, [laptop, {...desk, connector: 'DP-3'}]), [1, false]);
check('screen: another one on the same connector', where(desk, [laptop, {...desk, serial: '9'}]), [1, false]);
check('screen: not connected', where(desk, [laptop]), [0, true]);
check('screen: the main one changed', where({...laptop, connector: 'X', serial: '7'}, [laptop]), [0, false]);
check('screen: not recorded', where(null, [desk, laptop]), [0, false]);

// --- format
const window = {appId: 'x.desktop', workspace: 0, rect: {x: 0, y: 0, w: 1, h: 1}};
const good = {version: 1, savedAt: '2026-12-25T10:00:00.000Z', workspaces: [ws('a')], windows: [window]};
const json = (changes, change) => JSON.stringify({...good, ...changes, ...change && {windows: [{...window, ...change}]}});
check('valid file accepted', parse(json()).windows.length, 1);
check('version 1 becomes 2', [parse(json()).version, parse(json()).windows[0].monitor], [2, null]);
check('damaged files rejected', ['{', 'null', '{"version":2}', '[]', '3', json({version: 3}), json({}, {workspace: 5}),
    json({}, {rect: {x: 'a'}})].map(text => fails(() => parse(text))), Array(8).fill(true));
const full = {version: 2, name: 'Work', savedAt: good.savedAt, workspaces: [ws('a', 'Code')], windows: [{
    ...window, appName: 'X', wmClass: 'x', title: 'secret.txt', maximized: 2, fullscreen: false, minimized: true, sticky: true,
    monitor: {connector: 'DP-1', vendor: 'V', product: 'P', serial: 'S', primary: false},
}], extras: {tiling: {deep: [1, 2]}, unknown: 'kept'}};
check('version 2 round trip', parse(JSON.stringify(full)), {...full, windows: [parse(JSON.stringify(full)).windows[0]]});
check('unknown extras are kept', parse(JSON.stringify(full)).extras, full.extras);

const out = JSON.stringify(forExport(parse(JSON.stringify(full))));
check('export: nothing personal', ['secret', '"S"', '"a"', 'tiling'].filter(t => out.includes(t)), []);
check('export can be imported', parseImport(out).windows[0].maximized, 2);
check('export leaves out windows without an app', forExport({...full, windows: [...full.windows, {...full.windows[0], appId: 'window:3'}]}).windows.length, 1);

// --- import: whatever a stranger may send
const refused = text => fails(() => parseImport(text));
check('import: normal file', parseImport(json()).windows[0].appId, 'x.desktop');
check('import: 1000 windows', parseImport(json({windows: Array(1000).fill(window)})).windows.length, 1000);
check('import: 10,000 windows', refused(json({windows: Array(10000).fill(window)})));
const apps = n => json({windows: Array.from({length: n}, (_, i) => ({...window, appId: `a${i}.desktop`}))});
check('import: 50 apps, not 51', [parseImport(apps(50)).windows.length, refused(apps(51))], [50, true]);
check('import: 37 workspaces', refused(json({workspaces: Array(37).fill(ws('a'))})));
check('import: deep nesting', refused('['.repeat(200000) + ']'.repeat(200000)));
check('import: deep nesting where it is ignored',
    parseImport(json().replace('"version"', `"more":${'['.repeat(5000)}${']'.repeat(5000)},"version"`)).windows.length, 1);
for (const id of ['../../evil.desktop', '/usr/share/applications/x.desktop', 'a\\b.desktop', '.hidden.desktop', 'x', '',
    'rm -rf ~', 'x.desktop\n', `${'a'.repeat(300)}.desktop`, 7, null, ['x.desktop'], {}])
    check(`import: app id ${JSON.stringify(id).slice(0, 40)}`, refused(json({}, {appId: id})));
check('import: spaces in an app id are real', parseImport(json({}, {appId: 'wine-Foo Bar.desktop'})).windows.length, 1);
for (const [key, values] of Object.entries({
    rect: [null, [], 'x', {x: 0, y: 0, w: 1}, {x: 0, y: 0, w: 1, h: null}, {x: 1e9, y: 0, w: 1, h: 1}],
    workspace: [-1, 1, 0.5, '0', null], maximized: [9, -1, 'yes', 1.5], fullscreen: [1, 'true', {}], sticky: ['x'],
    minimized: [0], title: [1, {}], appName: [[]], wmClass: [5], monitor: ['DP-1', [], {connector: 1}, {primary: 'x'}],
}))
    check(`import: wrong ${key}`, values.map(v => refused(json({}, {[key]: v}))), values.map(() => true));
check('import: infinite numbers', refused(json({}, {rect: {x: 0, y: 0, w: 1, h: 1}}).replace('"w":1', '"w":1e999')));
check('import: not a number', refused(json().replace('"w":1', '"w":NaN')));
check('import: wrong top level', [{version: '2'}, {savedAt: 'soon'}, {savedAt: 5}, {workspaces: {}}, {workspaces: [1]},
    {windows: 'x'}, {windows: [null]}, {name: {}}, {extras: []}].map(c => refused(json(c))), Array(9).fill(true));
const dirty = parseImport(json({
    name: `A\u0000b\u202ec\ud800${'x'.repeat(100)}`, extras: {tiling: {run: 'x'}}, command: 'rm', __proto__x: 1,
}, {title: 'theirs', exec: '/bin/sh', monitor: {connector: 'DP-1', serial: '1'}}));
check('import: only known fields survive', [Object.keys(dirty), Object.keys(dirty.windows[0]), dirty.extras],
    [['version', 'name', 'savedAt', 'workspaces', 'windows', 'extras'], ['appId', 'appName', 'wmClass', 'title', 'workspace',
        'rect', 'maximized', 'fullscreen', 'minimized', 'sticky', 'monitor'], {}]);
check('import: no title, id or serial number', [dirty.windows[0].title, dirty.workspaces[0].id, dirty.windows[0].monitor.serial], ['', '', '']);
check('import: a clean, short name', [/^A b c x+$/.test(dirty.name), dirty.name.length], [true, 60]);
check('import: a prototype is just a dropped key',
    [parseImport(json().replace('"version"', '"__proto__":{"bad":1},"version"')).bad ?? null, {}.bad ?? null], [null, null]);
check('unique names', [uniqueName('Work', ['Work', 'Work 2']), uniqueName(' ', [])], ['Work 3', 'Profile']);

// --- files (in a folder of their own; settings live in memory)
const base = GLib.dir_make_tmp('spaces-store-XXXXXX');
const put = (path, text) => GLib.file_set_contents(`${base}/${path}`, text);
const get = path => new TextDecoder().decode(GLib.file_get_contents(`${base}/${path}`)[1]);
const exists = path => GLib.file_test(`${base}/${path}`, GLib.FileTest.EXISTS);
const main = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.spaces'});
const own = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.spaces.profiles'});
const damaged = [];
const open = () => new Store(main, own, path => damaged.push(path), base);
const names = s => s.list().map(p => p.name);

check('no files, no profiles', [open().list(), open().current], [[], null]);
put('layout.json', json());
let store = open();
check('the 0.1 layout becomes the first profile', [names(store), store.current], [['My layout'], 'first']);
check('its file stays', get('layout.json') === json());
store.remove('first');
store = open();
check('deleted, it does not come back', [names(store), exists('layout.json')], [[], true]);

store.write('a', parse(JSON.stringify(full)));
check('files are private', Gio.File.new_for_path(store.path('a')).query_info('unix::mode', 0, null).get_attribute_uint32('unix::mode') & 0o777, 0o600);
const copy = store.duplicate('a');
check('duplicate', names(store), ['Work', 'Work 2']);
check('duplicate keeps everything', store.load(copy).extras, full.extras);
store.rename(copy, ' Home ');
check('rename', names(open()), ['Home', 'Work']);
check('rename: taken, empty or gone', [() => store.rename(copy, 'Work'), () => store.rename(copy, ' '), () => store.rename('no', 'x')].map(fails), [true, true, true]);
check('an id is never a path', ['../a', 'a/b', '', '.'].map(id => fails(() => store.path(id))), [true, true, true, true]);

store.setLogin(copy);
check('login profile', [main.get_boolean('auto-restore'), store.login, store.list().map(p => p.login)], [true, copy, [true, false]]);
store.remove(copy);
check('deleting it turns login restore off', [main.get_boolean('auto-restore'), store.login], [false, null]);
store.current = 'a';
store.setLogin('');
check('login: last used', store.login, 'a');
store.setLogin(null);

store.exportTo('a', `${base}/out.json`);
const id = store.importFrom(`${base}/out.json`);
check('export and import', [names(store), store.load(id).windows[0].title], [['Work', 'Work 2'], '']);
put('later.json', JSON.stringify({...JSON.parse(get('out.json')), name: 'Stranger', savedAt: '+012345-01-01T00:00:00Z'}));
own.reset('last');
store.setLogin('');
const stranger = store.importFrom(`${base}/later.json`);
check('import: the date is that of the import', Math.abs(Date.parse(store.load(stranger).savedAt) - Date.now()) < 5000, true);
check('import: never the login profile by itself', store.login, null);
store.current = 'a';
check('login: the last used one', store.login, 'a');
store.setLogin(null);
store.remove(stranger);
check('a date nobody can write down', ['+012345-01-01T00:00:00Z', 'x', ''].map(d => savedText(d, '%Y')), ['', '', '']);
put('huge.json', ' '.repeat(1024 * 1024 + 1));
check('import: huge file, folder, device, missing', ['huge.json', '.', '../../dev/zero', 'nothing'].map(p => fails(() => store.importFrom(`${base}/${p}`))), [true, true, true, true]);
check('a refused import leaves nothing', names(store), ['Work', 'Work 2']);

put('profiles/a.json', '{broken');
check('damaged: set aside, told, the rest stays', [names(store), get('profiles/a.json.bak'), damaged.length], [['Work 2'], '{broken', 1]);
put('profiles/not a profile.json', '{');
check('strange file names are ignored', [names(store), exists('profiles/not a profile.json')], [['Work 2'], true]);
store.write('b', {...parse(JSON.stringify(full)), name: 'Later', savedAt: '2027-01-01T00:00:00.000Z'});
check('without a last one, the newest is current', store.current, 'b');
store.current = id;
check('the last used one is current', store.current, id);
GLib.spawn_command_line_sync(`rm -r ${base}/profiles`);
put('layout.json', '{broken');
check('damaged 0.1 layout: set aside', [names(open()), get('layout.json.bak'), damaged.length], [[], '{broken', 2]);
GLib.spawn_command_line_sync(`rm -r ${base}`);

System.exit(failed ? 1 : 0);
