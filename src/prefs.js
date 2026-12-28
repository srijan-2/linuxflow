// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {PAGES} from './prefs/index.js';
import {profilesPage} from './prefs/profiles.js';

const SHORTCUTS = {
    'new-workspace': 'New workspace',
    'rename-workspace': 'Rename current workspace',
    'delete-workspace': 'Delete current workspace',
    'reorder-workspace-left': 'Move current workspace left',
    'reorder-workspace-right': 'Move current workspace right',
};

export default class SpacesPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        const page = new Adw.PreferencesPage({title: 'Spaces', icon_name: 'view-grid-symbolic'});
        window.add(page);

        const workspaces = new Adw.PreferencesGroup({title: 'Workspaces'});
        page.add(workspaces);
        for (const [key, title, subtitle] of [
            ['manage-workspaces', 'Keep empty workspaces',
                'Off restores the GNOME workspace settings you had before Spaces'],
            ['auto-restore', 'Restore layout at login',
                'Opens the apps of your saved layout once after you log in'],
        ]) {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            workspaces.add(row);
        }

        const shortcuts = new Adw.PreferencesGroup({
            title: 'Shortcuts',
            description: 'Select one, then press the new keys',
        });
        page.add(shortcuts);
        for (const [key, title] of Object.entries(SHORTCUTS)) {
            const row = new Adw.ActionRow({title, activatable: true});
            const label = new Gtk.ShortcutLabel({disabled_text: 'Not set', valign: Gtk.Align.CENTER});
            const show = () => (label.accelerator = settings.get_strv(key)[0] ?? '');
            settings.connect(`changed::${key}`, show);
            show();
            row.add_suffix(label);
            row.connect('activated', () => this._record(window, settings, key, title));
            shortcuts.add(row);
        }

        window.add(profilesPage(window, settings, this.getSettings('org.gnome.shell.extensions.spaces.profiles')));

        if (Object.keys(PAGES).length)
            this._fillModules(window, settings);
    }

    _fillModules(window, settings) {
        const page = new Adw.PreferencesPage({title: 'Modules', icon_name: 'application-x-addon-symbolic'});
        window.add(page);
        const group = new Adw.PreferencesGroup({
            title: 'Modules',
            description: 'Each works on its own and can be turned off at any time',
        });
        page.add(group);
        for (const [name, {title, subtitle, fill}] of Object.entries(PAGES)) {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(`module-${name}`, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
            if (!fill)
                continue;
            const open = new Gtk.Button({
                icon_name: 'emblem-system-symbolic', tooltip_text: `${title} settings`,
                valign: Gtk.Align.CENTER, css_classes: ['flat'],
            });
            open.connect('clicked', () => {
                const own = new Adw.PreferencesPage();
                fill(own, this.getSettings(`org.gnome.shell.extensions.spaces.${name}`), window, settings);
                const view = new Adw.ToolbarView({content: own});
                view.add_top_bar(new Adw.HeaderBar());
                window.push_subpage(new Adw.NavigationPage({title, child: view}));
            });
            row.add_suffix(open);
        }
    }

    // Combinations already in use are taken by GNOME Shell before they get here, so what is
    // recorded cannot clash with them.
    _record(parent, settings, key, title) {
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
}
