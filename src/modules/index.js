// SPDX-License-Identifier: GPL-2.0-or-later
// Every optional module, in start order. Each has a "module-<name>" switch in the settings.

import {Command} from './command.js';
import {Glass} from './glass.js';

export const MODULES = {
    glass: Glass,
    command: Command,
};
