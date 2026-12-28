// SPDX-License-Identifier: GPL-2.0-or-later
// Adding to and taking away from GNOME's quick settings panel.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

// A panel indicator that carries these items (colSpan 2 is a full row). Returns it, or throws if the panel has no
// quick settings (the module is then stopped by the manager).
export function install(items, span = 1) {
    const indicator = new SystemIndicator();
    indicator.quickSettingsItems.push(...items);
    Main.panel.statusArea.quickSettings.addExternalIndicator(indicator, span);
    return indicator;
}

export function uninstall(indicator) {
    // a toggle's menu lives in the panel's overlay, not inside the toggle
    indicator?.quickSettingsItems.forEach(item => {
        item.menu?.destroy();
        item.destroy();
    });
    indicator?.destroy();
}
