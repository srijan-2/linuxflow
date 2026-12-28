// SPDX-License-Identifier: GPL-2.0-or-later
// Every optional module, in start order. Each has a "module-<name>" switch in the settings.

import {Control} from './control.js';
import {Flow} from './flow.js';
import {Glass} from './glass.js';

export const MODULES = {
    glass: Glass,
    flow: Flow,
    control: Control,
};
