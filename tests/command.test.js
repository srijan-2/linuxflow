// gjs -m tests/command.test.js: ranking, usage, calculator and command parsing
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {calculate} from '../src/modules/command/calc.js';
import {argvText, cleanCommands, cleanProjects, parseArgv} from '../src/modules/command/commands.js';
import {boost, bump, HALF_LIFE, MAX_USAGE, rank, scoreText} from '../src/modules/command/rank.js';

let failed = 0;
const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        failed++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const order = (query, titles, usage = {}, now = 0) =>
    rank(titles.map(t => (typeof t === 'string' ? {id: t, title: t} : t)), query, usage, now).map(i => i.title);

// ---- ranking: query, candidates in any order, expected order
const TABLE = [
    ['fire', ['Fireplace Designer', 'Firefox', 'Fire', 'Campfire'], ['Fire', 'Firefox', 'Fireplace Designer', 'Campfire']],
    ['code', ['Visual Studio Code', 'Codec Tools', 'Code', 'Barcode Scanner'], ['Code', 'Codec Tools', 'Visual Studio Code', 'Barcode Scanner']],
    ['vsc', ['Visual Studio Code', 'Vscreen', 'Very Special Calculator'], ['Vscreen', 'Very Special Calculator', 'Visual Studio Code']],
    ['gc', ['Google Chrome', 'GNOME Calculator', 'Geany'], ['GNOME Calculator', 'Google Chrome']],
    ['ffx', ['Firefox', 'Files', 'Fox'], ['Firefox']],
    ['cafe', ['Café Menu', 'Cafeteria', 'Decaf'], ['Café Menu', 'Cafeteria']],
    ['CAFÉ', ['cafe', 'Cafe Society'], ['cafe', 'Cafe Society']],
    ['text edit', ['Text Editor', 'Edit Text Files', 'Context Editor'], ['Text Editor', 'Edit Text Files', 'Context Editor']],
    ['term', ['Terminal', 'Determine', 'Alacritty Terminal'], ['Terminal', 'Alacritty Terminal', 'Determine']],
    ['set', ['Settings', 'Tweaks and Settings', 'Reset'], ['Settings', 'Tweaks and Settings', 'Reset']],
];
for (const [query, titles, expected] of TABLE) {
    const got = order(query, [...titles].reverse());
    check(`order for "${query}"`, same(got, expected), got.join(' | '));
    check(`same order whatever the input order for "${query}"`, same(order(query, titles), got), order(query, titles).join(' | '));
}
check('no match is left out', same(order('zzz', ['Firefox', 'Files']), []));
check('a single letter is not fuzzy', same(order('x', ['Firefox', 'Files']), ['Firefox']), order('x', ['Firefox', 'Files']));
check('keywords find, but weigh less', same(order('browser', [{id: 'a', title: 'Web', keywords: 'Browser'}, {id: 'b', title: 'Browser Tools'}]), ['Browser Tools', 'Web']));
check('every word has to match', same(order('files home', [{id: 'a', title: 'Files', keywords: 'home folder'}, {id: 'b', title: 'Files'}]), ['Files']));
check('classes: exact > prefix > word start > acronym > substring > fuzzy', (() => {
    const s = [scoreText('ab', 'ab'), scoreText('ab', 'abc'), scoreText('ab', 'x ab'), scoreText('ab', 'a bx'), scoreText('ab', 'xaby'), scoreText('ab', 'xa yb')];
    return s.every((v, i) => !i || s[i - 1] > v);
})());

// destructive ones never win on a loose match
const power = {id: 'p', title: 'Power Off', destructive: true};
const poster = {id: 'q', title: 'Photo Editor'};
check('destructive fuzzy match is not first', order('pof', [power, poster, {id: 'z', title: 'Paint Of Fire'}])[0] !== 'Power Off',
    order('pof', [power, poster]).join(' | '));
check('destructive prefix match may be first', order('pow', [power, poster])[0] === 'Power Off');
check('a lone loose destructive match still shows', same(order('pwr', [power]), ['Power Off']));

// ---- usage
const DAY = 86400;
{
    const usage = {};
    bump(usage, 'Fox', 0);
    bump(usage, 'Fox', 0);
    const items = ['Foo Bar', 'Fox Trot'].map(t => ({id: t === 'Fox Trot' ? 'Fox' : t, title: t}));
    check('what is used comes first among equals', same(rank(items, 'fo', usage, 0).map(i => i.title), ['Fox Trot', 'Foo Bar']));
    check('exact still beats a used prefix', same(rank([{id: 'a', title: 'Fox'}, {id: 'Fox', title: 'Foxglove'}], 'fox', usage, 0).map(i => i.title), ['Fox', 'Foxglove']));
    check('use decays by half in HALF_LIFE', Math.abs(boost(usage, 'Fox', HALF_LIFE) / boost(usage, 'Fox', 0) - 1) < 0.5 &&
        boost(usage, 'Fox', 30 * HALF_LIFE) < 1, boost(usage, 'Fox', 30 * HALF_LIFE));
    check('old heavy use gives way to fresh use', (() => {
        const u = {old: [20, 0], fresh: [3, 60 * DAY]};
        return boost(u, 'fresh', 60 * DAY) > boost(u, 'old', 60 * DAY);
    })());
    check('boost stays under the gap between classes', boost({x: [1e9, 0]}, 'x', 0) < 100);
    const many = {};
    for (let i = 0; i < MAX_USAGE + 50; i++)
        bump(many, `id${i}`, i);
    check('usage is pruned, the oldest go', Object.keys(many).length === MAX_USAGE && !('id0' in many) && `id${MAX_USAGE + 49}` in many);
}
{
    const entries = Array.from({length: 500}, (_, i) => ({id: `a${i}`, title: `Application ${i} Name${i % 7}`, keywords: `generic keyword${i}`}));
    const usage = {};
    entries.slice(0, 100).forEach(e => bump(usage, e.id, 0));
    const queries = ['a', 'ap', 'app', 'appl', 'applic', 'applicat', 'application 4', 'ap42', 'nm3', 'zzzz'];
    let ms = Infinity; // of the quickest round: the others also measure what else the computer does
    for (let round = 0; round < 10; round++) {
        const start = GLib.get_monotonic_time();
        for (const q of queries)
            rank(entries, q, usage, 0);
        ms = Math.min(ms, (GLib.get_monotonic_time() - start) / 1000 / queries.length);
    }
    check('500 entries rank in under 5 ms per keystroke', ms < 5, ms);
    print(`     ${ms.toFixed(2)} ms per keystroke for 500 entries`);
}

// ---- calculator
const calc = text => calculate(text)?.text ?? null;
for (const [text, want] of [
    ['1+2', '3'], ['2 * (3 + 4)', '14'], ['2^3^2', '512'], ['-2^2', '-4'], ['2^-1', '0.5'], ['7 % 3', '1'], ['7 % -3', '1'],
    ['1,5 * 2', '3'], ['1.5+1,5', '3'], ['0.1 + 0.2', '0.3'], ['100 + 10%', '110'], ['100 - 10%', '90'], ['50%', '0.5'], ['200 * 10%', '20'],
    ['sqrt(16) + max(1; 5; 3)', '9'], ['abs(-3)', '3'], ['round(2.5)', '3'], ['=pi', '3.14159265359'], ['= e', '2.71828182846'],
    ['2 × 3 ÷ 4', '1.5'], ['(1+2)*(3+4)', '21'], ['--3', '3'], ['10/4', '2.5'], ['1/3', '0.333333333333'], ['ln(e)', '1'], ['log(1000)', '3'],
    ['2^0.5*2^0.5', '2'], ['  3  +  4  ', '7'],
]) {
    check(`${text} = ${want}`, calc(text) === want, calc(text));
}
for (const text of ['', '42', 'pi', '1/0', '1 % 0', '5/(3-3)', 'sqrt(-1)', '1+', '(1', '1)', 'x+1', 'alert(1)', '1+2; 3', 'max()', '2**3', 'foo(1)',
    '1e3+1', 'ln(0)', '10^1000', 'process', '`1`', '1 2', '__proto__', 'constructor(1)', 'toString', 'max(1;)']) {
    check(`not a calculation: "${text}"`, calc(text) === null, calc(text));
}
{
    const start = GLib.get_monotonic_time();
    check('a very long input is refused', calc('1+'.repeat(5000) + '1') === null);
    check('deep nesting is refused, not a stack overflow', calc('('.repeat(5000) + '1' + ')'.repeat(5000) + '+1') === null);
    check('deep nesting within the limit works', calc('('.repeat(30) + '1' + ')'.repeat(30) + '+1') === '2');
    check('a long chain of minus signs is refused', calc('-'.repeat(5000) + '1') === null);
    check('an exponent tower is cheap', calc('9^9^9^9') === null);
    check('hostile input is quick', (GLib.get_monotonic_time() - start) / 1000 < 100, (GLib.get_monotonic_time() - start) / 1000);
    check('no eval, no Function in the parser', !/\beval\b|new Function|Function\(/.test(new TextDecoder().decode(Gio.File.new_for_uri(import.meta.url.replace('/tests/command.test.js', '/src/modules/command/calc.js')).load_contents(null)[1]).replace(/\/\/.*/g, '')));
}

// ---- commands
check('quoted arguments stay together', same(parseArgv('code --folder-uri "a b"'), ['code', '--folder-uri', 'a b']));
check('a shell metacharacter is only text', same(parseArgv('echo ; rm -rf /'), ['echo', ';', 'rm', '-rf', '/']));
check('empty or broken quoting is refused', parseArgv('') === null && parseArgv('   ') === null && parseArgv('a "b') === null);
check('too many arguments are refused', parseArgv(Array(100).fill('a').join(' ')) === null);
check('text round trip', same(parseArgv(argvText(['x', 'a b', "it's"])), ['x', 'a b', "it's"]), argvText(['x', 'a b', "it's"]));
check('bad stored commands are left out', same(cleanCommands([['ok', ['a'], true], ['', ['a'], false], ['x', [], false], ['y', [1], false], null, 'z']), [{name: 'ok', argv: ['a'], ask: true}]));
check('bad stored projects are left out', same(cleanProjects([['p', '/tmp/x'], ['q', 'relative'], ['', '/x'], null]), [{name: 'p', path: '/tmp/x'}]));
check('anything not a list is no commands', cleanCommands(undefined).length === 0 && cleanProjects('x').length === 0);

if (failed)
    imports.system.exit(1);
