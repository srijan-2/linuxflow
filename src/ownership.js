// SPDX-License-Identifier: GPL-2.0-or-later
// The only code that changes GNOME's own settings. Gio only, so restore.js can use it without the Shell.
import Gio from 'gi://Gio';

const mutterSettings = () => new Gio.Settings({schema_id: 'org.gnome.mutter'});
const wmSettings = () => new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
// null means "the user never set it", so restore resets instead of pinning today's default
const userValue = (s, key) => s.get_user_value(key)?.recursiveUnpack() ?? null;

export function takeOver(settings, workspaceCount) {
    if (settings.get_string('snapshot'))
        return; // already done; later changes by the user are theirs

    const mutter = mutterSettings();
    const wm = wmSettings();
    const dynamic = mutter.get_boolean('dynamic-workspaces');

    settings.set_string('snapshot', JSON.stringify({
        dynamic,
        userDynamic: userValue(mutter, 'dynamic-workspaces'),
        userCount: userValue(wm, 'num-workspaces'),
        userNames: userValue(wm, 'workspace-names'),
    }));
    Gio.Settings.sync(); // the snapshot must be on disk before anything changes

    if (!dynamic)
        return;
    // Count first: the other order merges windows into the last workspace.
    wm.set_int('num-workspaces', workspaceCount);
    mutter.set_boolean('dynamic-workspaces', false);
    Gio.Settings.sync(); // a caller that exits right away would lose the last write
}

export function restore(settings) {
    const text = settings.get_string('snapshot');
    if (!text)
        return;

    let saved;
    try {
        saved = JSON.parse(text);
    } catch (e) {
        console.warn(`Spaces: unreadable snapshot, GNOME settings left as they are: ${text}`);
    }

    const put = (s, key, value, set) => value === null ? s.reset(key) : set(key, value);
    const mutter = mutterSettings();
    const wm = wmSettings();

    // names go back only if they are still the ones Spaces mirrored there
    const mirrored = settings.get_value('workspaces').deepUnpack().map(([, name]) => name);
    if (saved && mirrored.length && JSON.stringify(wm.get_strv('workspace-names')) === JSON.stringify(mirrored))
        put(wm, 'workspace-names', saved.userNames, (k, v) => wm.set_strv(k, v));

    // a user who already had static workspaces had nothing else changed
    if (saved?.dynamic === true) {
        // dynamic first: shrinking the count while static would merge windows
        put(mutter, 'dynamic-workspaces', saved.userDynamic, (k, v) => mutter.set_boolean(k, v));
        put(wm, 'num-workspaces', saved.userCount, (k, v) => wm.set_int(k, v));
    }
    settings.reset('snapshot');
    Gio.Settings.sync();
}
