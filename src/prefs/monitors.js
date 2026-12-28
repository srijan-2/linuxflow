// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';

const HOW = [
    ['Shortcuts and scrolling', 'They switch the monitor the pointer is on. A shortcut that moves a window acts on the monitor of that window'],
    ['Moving a window to another monitor', 'It joins the workspace that monitor is showing'],
    ['Unplugging a monitor', 'Its windows go to their workspaces on the remaining one, and return when you plug it in again'],
];

const LIMITS = [
    ['The cards, the workspace indicator and swipes in the overview', 'These are about the main monitor only. In the overview, other monitors show the windows of their current workspace'],
    ['Other extensions and saved layouts', 'They see where GNOME keeps the windows. That can differ from what you see, for windows on other monitors than the main one'],
    ['GNOME’s “Workspaces on primary display only”', 'Choosing it in GNOME’s settings pauses this module. Turn the module off and on to start it again'],
    ['A window that reaches across two monitors', 'It comes and goes with the monitor that holds most of it'],
];

export const monitors = {
    title: 'Monitors (experimental)',
    subtitle: 'Switch workspaces on each monitor by itself',
    fill(page) {
        const group = (title, description, rows) => {
            const box = new Adw.PreferencesGroup({title, description});
            rows.forEach(([name, subtitle]) => box.add(new Adw.ActionRow({title: name, subtitle})));
            page.add(box);
        };
        group('How it works', 'GNOME has one current workspace for all monitors. This does not change that: windows are moved ' +
            'between GNOME’s workspaces behind the scenes, so that each monitor seems to have its own. While it is on, GNOME’s ' +
            '“Workspaces on all displays” is on too; your own choice comes back when you turn this off. ' +
            'With one monitor it does nothing.', HOW);
        group('What does not work', '', LIMITS);
    },
};
