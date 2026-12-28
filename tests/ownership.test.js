// Settings snapshot logic, against the in-memory GSettings backend.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import {restore, takeOver} from '../src/ownership.js';

const spaces = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.spaces'});
const mutter = new Gio.Settings({schema_id: 'org.gnome.mutter'});
const wm = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
const state = () => JSON.stringify([mutter.get_boolean('dynamic-workspaces'), wm.get_int('num-workspaces'),
    mutter.get_user_value('dynamic-workspaces') !== null, wm.get_user_value('num-workspaces') !== null]);
let failed = 0;
const check = (name, ok) => {
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
    failed += !ok;
};
const fresh = (dynamic, count) => {
    for (const [s, k] of [[mutter, 'dynamic-workspaces'], [wm, 'num-workspaces'], [spaces, 'snapshot'], [spaces, 'workspaces']])
        s.reset(k);
    if (dynamic !== null)
        mutter.set_boolean('dynamic-workspaces', dynamic);
    if (count !== null)
        wm.set_int('num-workspaces', count);
};

fresh(true, 2);
let before = state();
takeOver(spaces, 5);
check('take over: static with current count', !mutter.get_boolean('dynamic-workspaces') && wm.get_int('num-workspaces') === 5);
takeOver(spaces, 9);
check('second take over changes nothing', wm.get_int('num-workspaces') === 5);
restore(spaces);
check('restore returns originals', state() === before && spaces.get_string('snapshot') === '');
restore(spaces);
check('restore twice is harmless', state() === before);

fresh(null, null);
before = state();
takeOver(spaces, 3);
restore(spaces);
check('unset keys are reset, not pinned', state() === before);

fresh(false, 6);
before = state();
takeOver(spaces, 3);
check('already static: untouched', state() === before);
wm.set_int('num-workspaces', 8);
restore(spaces);
check('already static: restore keeps later count', wm.get_int('num-workspaces') === 8);

fresh(true, 4);
spaces.set_string('snapshot', '{broken');
before = state();
takeOver(spaces, 2);
check('corrupt snapshot: take over leaves settings', state() === before);
restore(spaces);
check('corrupt snapshot: restore leaves settings and clears it', state() === before && spaces.get_string('snapshot') === '');

const mirror = names => {
    spaces.set_value('workspaces', new GLib.Variant('a(ss)', names.map((n, i) => [`id${i}`, n])));
    wm.set_strv('workspace-names', names);
};
fresh(true, 4);
wm.set_strv('workspace-names', ['Mine']);
takeOver(spaces, 4);
mirror(['A', 'B']);
restore(spaces);
check('mirrored names go back to the originals', JSON.stringify(wm.get_strv('workspace-names')) === '["Mine"]');

fresh(false, 4);
wm.reset('workspace-names');
takeOver(spaces, 4);
mirror(['A', 'B']);
restore(spaces);
check('already static: names still restored', wm.get_user_value('workspace-names') === null);

fresh(true, 4);
takeOver(spaces, 4);
mirror(['A', 'B']);
wm.set_strv('workspace-names', ['Edited', 'B']);
restore(spaces);
check('names edited elsewhere are kept', wm.get_strv('workspace-names')[0] === 'Edited');

System.exit(failed ? 1 : 0);
