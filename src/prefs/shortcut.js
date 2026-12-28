// SPDX-License-Identifier: GPL-2.0-or-later
// A preferences row that shows a shortcut and records a new one.
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gtk from 'gi://Gtk';

export function shortcutRow(window, settings, key, title, subtitle = '') {
    const row = new Adw.ActionRow({title, subtitle, activatable: true});
    const label = new Gtk.ShortcutLabel({disabled_text: 'Not set', valign: Gtk.Align.CENTER});
    const show = () => (label.accelerator = settings.get_strv(key)[0] ?? '');
    settings.connect(`changed::${key}`, show);
    show();
    row.add_suffix(label);
    row.connect('activated', () => record(window, settings, key, title));
    return row;
}

// Combinations already in use are taken by GNOME Shell before they get here, so what is
// recorded cannot clash with them.
function record(parent, settings, key, title) {
    const dialog = new Adw.MessageDialog({
        transient_for: parent,
        modal: true,
        heading: title,
        body: 'Press a combination with Ctrl, Alt or Super.\nBackspace removes the shortcut, Esc cancels.\n' +
            'If something else happens, the combination is taken.',
    });
    dialog.add_response('cancel', 'Cancel');
    const keys = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
    keys.connect('key-pressed', (_, keyval, keycode, state) => {
        const mods = state & Gtk.accelerator_get_default_mod_mask();
        if (!mods && keyval === Gdk.KEY_Escape) {
            dialog.close();
        } else if (!mods && keyval === Gdk.KEY_BackSpace) {
            settings.set_strv(key, []);
            dialog.close();
        } else if (mods & ~Gdk.ModifierType.SHIFT_MASK) {
            // the key without Shift applied, which is how GNOME matches it
            const [, at, values] = parent.get_display().map_keycode(keycode);
            const i = at?.findIndex(k => k.group === 0 && k.level === 0) ?? -1;
            const base = Gdk.keyval_to_lower(i < 0 ? keyval : values[i]);
            if (Gtk.accelerator_valid(base, mods)) {
                settings.set_strv(key, [Gtk.accelerator_name(base, mods)]);
                dialog.close();
            }
        } else {
            return false; // Tab and Enter still reach the Cancel button
        }
        return true;
    });
    dialog.add_controller(keys);
    dialog.present();
}
