// SPDX-License-Identifier: GPL-2.0-or-later
// Which of GNOME's workspaces each window has to be on. No Shell imports, so it runs under plain gjs.
//
// Mutter shows one workspace on all monitors. So that every monitor can show its own, windows are kept on this rule:
// the workspace a monitor shows and the really active one trade places for the windows on that monitor. Everything
// visible is then on the active workspace, and all but two workspaces are where their name says.
// The main monitor shows the active workspace, so there nothing is traded at all.
//
// A state is {workspaces, active, primary, monitors, shown, windows}. Workspaces and window ids can be anything that
// compares with ===, monitors are strings.
//   shown    monitor -> the workspace it shows; monitors that are not connected keep theirs
//   windows  id -> {at: monitor, home: the workspace it belongs to, real: the one it is on, back}
//            back: the monitor it was on before that was unplugged, else null

export const trade = (workspace, shown, active) =>
    workspace === shown ? active : workspace === active ? shown : workspace;

// The next state. now: what Mutter has at this moment, {workspaces, active, primary, monitors, windows: [{id, at, real}]}.
// before: the last state, or null. wanted: id of a window that was just asked for, by Alt+Tab or a notification.
// In the result, active and each window's at and real are where they should be; the caller moves them there.
export function plan(before, now, wanted = null) {
    const {workspaces, primary, monitors} = now;
    const known = before ?? {workspaces, active: now.active, primary, monitors, shown: new Map(), windows: new Map()};
    const plugged = key => monitors.includes(key);
    // Mutter hands the windows of a deleted workspace to the one before it, or after it if it was the first
    const alive = workspace => {
        if (workspaces.includes(workspace))
            return workspace;
        const at = known.workspaces.indexOf(workspace);
        const others = [...known.workspaces.slice(0, Math.max(at, 0)).reverse(), ...known.workspaces.slice(at + 1)];
        return others.find(other => workspaces.includes(other)) ?? now.active;
    };
    const shown = new Map([...known.shown].map(([key, workspace]) => [key, alive(workspace)]));

    let active = now.active;
    const asked = known.windows.get(wanted);
    if (primary !== known.primary) {
        // each monitor goes on showing what it showed
        shown.set(known.primary, now.active);
        active = shown.get(primary) ?? now.active;
    } else if (asked && asked.at !== primary && plugged(asked.at) && workspaces.includes(known.active) &&
        now.active !== known.active && alive(asked.home) !== shown.get(asked.at)) {
        // GNOME switched the main monitor to get at a window on another one: switch that one instead
        shown.set(asked.at, alive(asked.home));
        active = known.active;
    }
    shown.set(primary, active);
    monitors.filter(key => !shown.has(key)).forEach(key => shown.set(key, active));

    const windows = new Map();
    for (const {id, at, real} of now.windows) {
        const last = known.windows.get(id);
        let back = last?.back ?? null;
        const byCable = !!last && at !== last.at && (!plugged(last.at) || at === back);
        // moved by someone, or new: it belongs to what that place stood for
        let home = trade(real, shown.get(byCable ? last.at : at), now.active);
        if (last && (byCable || at === last.at) && (real === last.real || !workspaces.includes(last.real)))
            home = alive(last.home);
        if (last && !plugged(last.at))
            back ??= last.at;
        const returns = back !== null && plugged(back);
        const place = returns ? back : at;
        windows.set(id, {at: place, home, real: trade(home, shown.get(place), active), back: returns ? null : back});
    }
    return {workspaces, active, primary, monitors, shown, windows};
}

// A name for each monitor that stays the same when it is plugged in again, even into another socket.
// screens: [{connector, vendor, product, serial}], names: those already in use.
export function nameMonitors(screens, names) {
    const full = ({connector, vendor, product, serial}) => [vendor, product, serial, connector].join('|');
    const present = screens.map(full);
    return screens.map((screen, i) => {
        if (names.includes(present[i]) || !screen.serial)
            return present[i];
        const same = names.find(name => !present.includes(name) &&
            name.startsWith(`${screen.vendor}|${screen.product}|${screen.serial}|`));
        if (same)
            present[i] = same; // two alike must not both become this one
        return present[i];
    });
}
