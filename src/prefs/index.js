// SPDX-License-Identifier: GPL-2.0-or-later
// One entry per optional module: {title, subtitle, fill(page, settings, window)}.
// fill() adds Adw.PreferencesGroups to the module's own page; leave it out if there is nothing to set.

import * as Dock from './dock.js';
import {flow} from './flow.js';
import * as Glass from './glass.js';

export const PAGES = {
    glass: {title: 'Glass', subtitle: 'One look, blur, and an accent from your wallpaper', fill: Glass.fill},
    flow,
    dock: {title: 'Dock', subtitle: 'Your apps at the edge of the screen, one set per workspace', fill: Dock.fill},
};
