// SPDX-License-Identifier: GPL-2.0-or-later
// Every optional module, in start order. Each has a "module-<name>" switch in the settings.

import {Flow} from './flow.js';
import {Glass} from './glass.js';
import {Monitors} from './monitors.js';

export const MODULES = {
    glass: Glass,
    flow: Flow,
    monitors: Monitors,
};
