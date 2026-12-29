// SPDX-License-Identifier: GPL-2.0-or-later
// Every optional module, in start order. Each has a "module-<name>" switch in the settings.

import {Command} from './command.js';
import {Control} from './control.js';
import {Depth} from './depth.js';
import {Dock} from './dock.js';
import {Flow} from './flow.js';
import {Glass} from './glass.js';
import {Monitors} from './monitors.js';
import {Motion} from './motion.js';
import {Tiling} from './tiling.js';
import {Widgets} from './widgets.js';

export const MODULES = {
    glass: Glass,
    motion: Motion,
    flow: Flow,
    dock: Dock,
    tiling: Tiling,
    command: Command,
    control: Control,
    widgets: Widgets,
    depth: Depth,
    monitors: Monitors,
};
