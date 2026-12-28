// SPDX-License-Identifier: GPL-2.0-or-later
// One entry per optional module: {title, subtitle, fill(page, settings, window)}.
// fill() adds Adw.PreferencesGroups to the module's own page; leave it out if there is nothing to set.
import {DepthPage} from './depth.js';

export const PAGES = {
    depth: DepthPage,
};
