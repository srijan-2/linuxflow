// SPDX-License-Identifier: GPL-2.0-or-later
// Workspace identities and names. No Shell imports, so it runs under plain gjs.
// An entry is {id, name}; name '' means unnamed.

// After enable or login only positions are known: the Nth saved entry is the Nth workspace.
export function load(saved, count, gnomeNames, newId) {
    return Array.from({length: count}, (_, i) =>
        saved[i] ?? {id: newId(), name: saved.length ? '' : gnomeNames[i] ?? ''});
}

// While running, entries stick to their workspace object, whatever moved, appeared or vanished.
export function follow(known, workspaces, newId) {
    return new Map(workspaces.map(ws => [ws, known.get(ws) ?? {id: newId(), name: ''}]));
}

export const displayName = (name, index) => name || `Workspace ${index + 1}`;
