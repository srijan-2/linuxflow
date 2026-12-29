// SPDX-License-Identifier: GPL-2.0-or-later
// Where windows go when every monitor has its own workspace, run with plain gjs. A small stand-in for Mutter does what
// its source says (46.2, src/core/workspace.c, meta-workspace-manager.c and window.c), and plan() has to cope.
import System from 'system';

import {nameMonitors, plan, trade} from '../src/modules/monitors/plan.js';

let failed = 0;
const eq = (got, want, name) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    failed += !ok;
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
};

class Mutter {
    constructor(workspaces, monitors) {
        Object.assign(this, {workspaces, active: workspaces[0], primary: monitors[0], monitors, windows: new Map()});
        this.next = workspaces.length;
        this.moves = 0;
        this.settle();
    }

    settle(wanted) {
        const windows = [...this.windows].map(([id, w]) => ({id, at: w.at, real: w.real}));
        this.state = plan(this.state ?? null, {
            workspaces: [...this.workspaces], active: this.active, primary: this.primary, monitors: [...this.monitors], windows,
        }, wanted);
        this.active = this.state.active;
        for (const [id, {at, real}] of this.state.windows) {
            this.moves += this.windows.get(id).real !== real;
            Object.assign(this.windows.get(id), {at, real});
        }
    }

    open(id, at) {
        this.windows.set(id, {at, real: this.active});
    }

    // on a monitor other than the main one, as the module does it
    show(key, workspace, carry) {
        if (key === this.primary) {
            this.active = workspace;
        } else {
            this.state.shown.set(key, workspace);
            if (carry !== undefined)
                this.state.windows.get(carry).home = workspace;
        }
        this.settle();
    }

    remove(workspace) {
        const i = this.workspaces.indexOf(workspace);
        const neighbour = this.workspaces[i - 1] ?? this.workspaces[i + 1];
        for (const w of this.windows.values())
            w.real = w.real === workspace ? neighbour : w.real;
        if (this.active === workspace)
            this.active = neighbour;
        this.workspaces.splice(i, 1);
    }

    unplug(key, primary) {
        this.monitors = this.monitors.filter(m => m !== key);
        if (this.primary === key)
            this.primary = primary;
        for (const w of this.windows.values())
            w.at = w.at === key ? this.primary : w.at;
    }

    visible(key) {
        return [...this.windows].filter(([, w]) => w.at === key && w.real === this.active).map(([id]) => id).sort((a, b) => a - b);
    }

    home(id) {
        return this.state.windows.get(id).home;
    }
}

// --- by hand

eq([0, 1, 2, 3].map(w => trade(w, 2, 0)), [2, 1, 0, 3], 'the shown and the active workspace trade places');
eq([0, 1, 2, 3].map(w => trade(trade(w, 2, 0), 2, 0)), [0, 1, 2, 3], 'trading twice changes nothing');

const start = () => {
    const m = new Mutter([0, 1, 2, 3], ['A', 'B']);
    [['A', 0], ['A', 1], ['B', 0], ['B', 1], ['B', 2]].forEach(([at, real], id) => m.windows.set(id, {at, real}));
    m.settle();
    return m;
};
let m = start();
eq(m.moves, 0, 'starting moves nothing');
m.show('B', 1);
eq([m.active, m.visible('A'), m.visible('B')], [0, [0], [3]], 'a switch on B changes B only');
m.show('A', 1);
eq([m.active, m.visible('A'), m.visible('B')], [1, [1], [3]], 'a switch on A changes A only');
m.show('A', 2);
eq([m.active, m.visible('A'), m.visible('B')], [2, [], [3]], 'and to an empty one');
m.active = m.windows.get(2).real; // Alt+Tab: GNOME goes to the workspace the window is really on
m.settle(2);
eq([m.active, m.visible('A'), m.visible('B')], [2, [], [2]], 'asking for a hidden window on B switches B, and A stays');
m.windows.get(1).at = 'B';
m.windows.get(1).real = m.active;
m.settle();
eq(m.home(1), 0, 'a window put on B belongs to what B shows');
m.windows.get(4).real = 1; // Flow or a restored profile says: workspace 1
m.settle();
eq(m.home(4), 1, 'a window sent to a workspace belongs to it');

m = start();
m.show('B', 2);
m.remove(2);
m.settle();
eq([m.state.shown.get('B'), m.visible('A'), m.visible('B')], [1, [0], [3, 4]], 'the workspace B shows is deleted: its windows stay in view');
m = start();
m.show('B', 2);
m.remove(0);
m.settle();
eq([m.active, m.visible('A'), m.visible('B'), m.home(2)], [1, [0, 1], [4], 1], 'the active one is deleted: B does not notice');

m = start();
m.show('B', 2);
m.unplug('B');
m.settle();
eq([m.visible('A'), m.windows.get(4).real, m.windows.get(2).real], [[0, 2], 2, 0], 'unplugged: the windows are on the workspaces they belong to');
m.monitors.push('B');
m.settle();
eq([m.visible('A'), m.visible('B'), m.state.windows.get(3)], [[0], [4], {at: 'B', home: 1, real: 1, back: null}], 'plugged in again: all as before');

m = start();
m.show('B', 2);
m.unplug('A', 'B');
m.settle();
eq([m.active, m.visible('B')], [2, [4]], 'the main monitor is unplugged: the other keeps its picture');
m.monitors.unshift('A');
m.primary = 'A';
m.settle();
eq([m.active, m.visible('A'), m.visible('B')], [0, [0], [4]], 'and both are back when it returns');

// with one monitor nothing is watched, so whatever happens until the next plug is only seen then
m = start();
m.show('B', 2);
m.unplug('A', 'B');
m.settle();
m.windows.get(4).real = 0; // sent to another workspace, one that A shows
m.active = 3;
m.monitors.unshift('A');
m.primary = 'A';
m.settle();
eq([m.active, m.state.shown.get('B'), m.home(4)], [0, 3, 0], 'what was done with one monitor counts when the other returns');
m = start();
m.show('B', 2);
m.unplug('B');
m.settle();
m.active = 3;
m.windows.get(3).real = 3;
m.monitors.push('B');
m.windows.get(3).at = 'B'; // this one Mutter brings back itself
m.settle();
eq([m.home(3), m.visible('B')], [3, [4]], 'also for windows that Mutter puts back by itself');

const screen = (connector, serial) => ({connector, vendor: 'V', product: 'P', serial});
eq(nameMonitors([screen('DP-1', '1')], ['V|P|1|HDMI-1']), ['V|P|1|HDMI-1'], 'the same monitor in another socket');
eq(nameMonitors([screen('DP-1', '')], ['V|P||HDMI-1']), ['V|P||DP-1'], 'without a serial number the socket decides');
eq(nameMonitors([screen('DP-1', '1'), screen('DP-2', '1')], ['V|P|1|DP-2', 'V|P|1|DP-3']), ['V|P|1|DP-3', 'V|P|1|DP-2'], 'two that claim to be the same');
eq(nameMonitors([screen('DP-1', '1'), screen('DP-4', '1')], ['V|P|1|DP-3']), ['V|P|1|DP-3', 'V|P|1|DP-4'], 'and only one of them is known');

// --- by chance

const SEEDS = 300, STEPS = 120;
const subset = (a, b) => a.every(x => b.includes(x));
let broken = null;
for (let seed = 1; seed <= SEEDS && !broken; seed++) {
    let r = seed * 7919;
    const dice = n => {
        r = r * 48271 % 2147483647;
        return r % n;
    };
    const pick = list => list[dice(list.length)];
    const all = ['A', 'B', 'C'];
    m = new Mutter([0, 1, 2, 3], all.slice(0, 1 + dice(3)));
    const trace = [];
    let id = 0;
    for (let step = 0; step < STEPS && !broken; step++) {
        const seen = new Map(m.monitors.map(key => [key, m.visible(key)]));
        const shown = new Map(m.state.shown);
        const homes = new Map([...m.state.windows].map(([key, w]) => [key, w.home]));
        const ids = [...m.windows.keys()];
        const op = pick(['open', 'close', 'show', 'show', 'show', 'show', 'carry', 'send', 'across', 'add', 'remove', 'reorder', 'ask', 'plug', 'plug', 'main', 'two']);
        let touched = null, wanted; // monitors whose picture may change; null for none
        const key = pick(m.monitors), one = ids.length ? pick(ids) : undefined;
        trace.push(`${op} ${key} ${one}`);
        if (op === 'open') {
            m.open(id++, key);
            touched = [key];
        } else if (op === 'close' && ids.length) {
            touched = [m.windows.get(one).at];
            m.windows.delete(one);
        } else if (op === 'show') {
            m.show(key, pick(m.workspaces));
            touched = [key];
        } else if (op === 'carry' && ids.length && m.windows.get(one).at !== m.primary && m.windows.get(one).real === m.active) {
            const at = m.windows.get(one).at;
            m.show(at, pick(m.workspaces), one);
            touched = [at];
            if (!m.visible(at).includes(one))
                broken = 'a window that was taken along is not visible';
        } else if (op === 'send' && ids.length) {
            m.windows.get(one).real = pick(m.workspaces);
            touched = [m.windows.get(one).at];
        } else if (op === 'across' && ids.length) {
            const w = m.windows.get(one);
            const visible = w.real === m.active;
            touched = [w.at, key];
            w.at = key;
            m.settle();
            if (visible && !m.visible(key).includes(one))
                broken = 'a visible window went out of sight on its way to another monitor';
        } else if (op === 'add' && m.workspaces.length < 9) {
            m.workspaces.push(m.next++);
        } else if (op === 'remove' && m.workspaces.length > 1) {
            m.remove(pick(m.workspaces));
            touched = 'more'; // the windows of a deleted workspace join others
        } else if (op === 'reorder') {
            m.workspaces.sort(() => dice(3) - 1);
        } else if (op === 'ask' && ids.length && m.windows.get(one).real !== m.active) {
            wanted = one;
            touched = [m.windows.get(one).at];
            m.active = m.windows.get(one).real;
        } else if (op === 'plug') {
            const change = pick(all);
            if (!m.monitors.includes(change)) {
                m.monitors.push(change);
                for (const [w, {back}] of m.state.windows) {
                    if (back === change && dice(2)) // Mutter sometimes puts them back by itself
                        m.windows.get(w).at = change;
                }
                touched = 'fewer';
            } else if (m.monitors.length > 1) {
                m.unplug(change, m.monitors.find(k => k !== change));
                touched = 'more';
            }
        } else if (op === 'main') {
            m.primary = key;
        } else if (op === 'two') { // two things before the next frame
            m.active = pick(m.workspaces);
            m.workspaces.push(m.next++);
            touched = [m.primary];
        }
        m.settle(wanted);
        if (wanted !== undefined && !m.visible(m.windows.get(wanted).at).includes(wanted))
            broken = 'a window that was asked for is not visible';
        for (const [k, w] of m.windows) {
            const {home, at} = m.state.windows.get(k);
            if (!m.workspaces.includes(w.real) || !m.workspaces.includes(home) || !m.monitors.includes(at))
                broken = `window ${k} is lost`;
            if (w.real !== trade(home, m.state.shown.get(at), m.active))
                broken = `window ${k} is on the wrong workspace`;
            if (!touched && homes.has(k) && homes.get(k) !== home)
                broken = `window ${k} belongs somewhere else now`;
        }
        if (m.state.shown.get(m.primary) !== m.active)
            broken = 'the main monitor does not show the active workspace';
        for (const monitor of m.monitors.filter(k => seen.has(k))) {
            const was = seen.get(monitor), is = m.visible(monitor);
            const ok = Array.isArray(touched) && touched.includes(monitor) ? true
                : touched === 'more' ? subset(was, is) : touched === 'fewer' ? subset(is, was)
                    : JSON.stringify(was) === JSON.stringify(is);
            if (!ok)
                broken = `monitor ${monitor} changed from ${was} to ${is}`;
            if (!touched && shown.get(monitor) !== m.state.shown.get(monitor))
                broken = `monitor ${monitor} shows another workspace`;
        }
        const quiet = m.moves;
        m.settle();
        if (m.moves !== quiet)
            broken = 'settling twice is not the same as once';
        if (broken)
            print(`seed ${seed}: ${trace.slice(-6).join(', ')}`);
    }
}
eq(broken, null, `${SEEDS} random runs of ${STEPS} steps lose no window and move none on another monitor`);

// how many windows a switch has to move, against shifting all workspaces of a monitor round
let traded = 0, shifted = 0;
m = new Mutter([0, 1, 2, 3, 4, 5], ['A', 'B']);
for (let i = 0; i < 24; i++)
    m.windows.set(i, {at: i % 2 ? 'B' : 'A', real: i % 6});
m.settle();
m.show('B', 3);
m.moves = 0;
for (let i = 0; i < 60; i++) {
    m.show('A', (i * 5 + 1) % 6);
    traded += m.moves;
    shifted += 12; // every window on B
    m.moves = 0;
}
eq(traded < shifted / 1.5, true, `a switch on the main monitor moves ${(traded / 60).toFixed(1)} windows, not ${shifted / 60}`);

print(failed ? `${failed} FAILED` : 'monitors: all passed');
System.exit(failed ? 1 : 0);
