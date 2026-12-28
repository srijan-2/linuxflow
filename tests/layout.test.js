import System from 'system';
import {assign, fromFraction, match, parse, toFraction} from '../src/layout.js';

let failed = 0;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` got ${JSON.stringify(actual)}`}`);
    failed += !ok;
};
const throws = text => {
    try {
        parse(text);
        return false;
    } catch {
        return true;
    }
};

const area = {x: 0, y: 32, width: 1920, height: 1048};
const rect = {x: 960, y: 32, width: 960, height: 1048};
check('rectangle round trip', fromFraction(toFraction(rect, area), area), rect);
check('scales to a smaller screen', fromFraction(toFraction(rect, area), {x: 0, y: 32, width: 1280, height: 688}),
    {x: 640, y: 32, width: 640, height: 688});
check('off-screen is pulled back', fromFraction({x: 0.9, y: -1, w: 0.5, h: 2}, area),
    {x: 960, y: 32, width: 960, height: 1048});

const w = (title, wmClass = 'c', workspace = 0) => ({title, wmClass, workspace});
check('titles win', [...match([w('a'), w('b')], [w('b'), w('a')])], [[0, 1], [1, 0]]);
check('fewer open than saved', [...match([w('a'), w('b')], [w('b')])], [[1, 0]]);
check('same titles: stay on their workspace', [...match([w('t', 'c', 1), w('t', 'c', 0)], [w('t', 'c', 0), w('t', 'c', 1)])],
    [[0, 1], [1, 0]]);

const ws = (id, name = '') => ({id, name});
check('by id after reorder', assign([ws('a'), ws('b')], [ws('b'), ws('a')]), [1, 0]);
check('by name, then position, then new', assign([ws('x', 'Web'), ws('y'), ws('z', 'Mail')], [ws('p'), ws('q', 'Web')]),
    [1, 2, 3]);
check('position when free', assign([ws('x'), ws('y')], [ws('p'), ws('q')]), [0, 1]);

const good = {version: 1, savedAt: 'now', workspaces: [ws('a')],
    windows: [{appId: 'x', workspace: 0, rect: {x: 0, y: 0, w: 1, h: 1}}]};
check('valid file accepted', parse(JSON.stringify(good)).windows.length, 1);
check('damaged files rejected', ['{', 'null', '{"version":2}',
    JSON.stringify({...good, windows: [{...good.windows[0], workspace: 5}]}),
    JSON.stringify({...good, windows: [{...good.windows[0], rect: {x: 'a'}}]})].map(throws), [true, true, true, true, true]);

System.exit(failed ? 1 : 0);
