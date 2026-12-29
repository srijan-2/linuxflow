// SPDX-License-Identifier: GPL-2.0-or-later
// The same page the preferences of Spaces show.
import Adw from 'gi://Adw';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {fillLock} from './prefs/lock.js';

export default class SpacesLockPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const page = new Adw.PreferencesPage();
        fillLock(page, this.getSettings());
        window.add(page);
    }
}
