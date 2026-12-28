// SPDX-License-Identifier: GPL-2.0-or-later
// Every optional module, in start order. Each has a "module-<name>" switch in the settings.

import {Command} from './command.js';
import {Flow} from './flow.js';
import {Glass} from './glass.js';

export const MODULES = {
    glass: Glass,
    flow: Flow,
    command: Command,
};
