import System from 'system';
import {displayName, follow, load} from '../src/model.js';

let failed = 0, n = 0;
const id = () => `new${++n}`;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` got ${JSON.stringify(actual)}`}`);
    failed += !ok;
};
const names = entries => [...entries].map(e => e.name);

check('first run adopts GNOME names', names(load([], 3, ['Code', 'Web'], id)), ['Code', 'Web', '']);
const saved = [{id: 'a', name: 'Code'}, {id: 'b', name: ''}];
check('saved entries win by position', load(saved, 2, ['other', 'other'], id), saved);
check('more workspaces than saved: extras unnamed', names(load(saved, 3, ['x', 'y', 'z'], id)), ['Code', '', '']);
check('fewer workspaces than saved', load(saved, 1, [], id), [saved[0]]);

const [x, y, z] = [{}, {}, {}];
const known = new Map([[x, {id: 'x', name: 'X'}], [y, {id: 'y', name: 'Y'}]]);
check('reorder keeps identity', [...follow(known, [y, x], id).values()].map(e => e.id), ['y', 'x']);
check('removed dropped, new one unnamed', names(follow(known, [y, z], id).values()), ['Y', '']);
check('placeholder name', [displayName('', 1), displayName('Mail', 1)], ['Workspace 2', 'Mail']);

System.exit(failed ? 1 : 0);
