// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {PAGES} from './prefs/index.js';
import {profilesPage} from './prefs/profiles.js';
import {shortcutRow} from './prefs/shortcut.js';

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
        for (const [key, title] of Object.entries(SHORTCUTS))
            shortcuts.add(shortcutRow(window, settings, key, title));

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
}
