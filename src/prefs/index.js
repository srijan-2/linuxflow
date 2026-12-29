// SPDX-License-Identifier: GPL-2.0-or-later
// One entry per optional module: {title, subtitle, fill(page, settings, window)}.
// fill() adds Adw.PreferencesGroups to the module's own page; leave it out if there is nothing to set.

import * as Command from './command.js';
import * as Control from './control.js';
import {DepthPage} from './depth.js';
import * as Dock from './dock.js';
import {flow} from './flow.js';
import * as Glass from './glass.js';
import {monitors} from './monitors.js';
import {fill as motion} from './motion.js';
import {tiling} from './tiling.js';
import * as Widgets from './widgets.js';

export const PAGES = {
    glass: {title: 'Glass', subtitle: 'One look, blur, and an accent from your wallpaper', fill: Glass.fill},
    motion: {title: 'Motion', subtitle: 'How windows, workspaces and menus move', fill: motion},
    flow,
    dock: {title: 'Dock', subtitle: 'Your apps at the edge of the screen, one set per workspace', fill: Dock.fill},
    tiling,
    command: {title: 'Command', subtitle: 'Search and run everything from the keyboard', fill: Command.fill},
    control: {title: 'Control', subtitle: 'Focus, battery, media, on-screen displays, grouped notifications, sound devices', fill: Control.fill},
    widgets: {title: 'Widgets', subtitle: 'Clock, calendar, battery, media and more on the desktop, below your windows', fill: Widgets.fill},
    depth: DepthPage,
    monitors,
};
