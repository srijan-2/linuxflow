// SPDX-License-Identifier: GPL-2.0-or-later
// One entry per optional module: {title, subtitle, fill(page, settings, window)}.
// fill() adds Adw.PreferencesGroups to the module's own page; leave it out if there is nothing to set.

import {fill as motion} from './motion.js';

export const PAGES = {
    motion: {title: 'Motion', subtitle: 'How windows, workspaces and menus move', fill: motion},
};
