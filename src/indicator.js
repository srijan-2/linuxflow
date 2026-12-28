// SPDX-License-Identifier: GPL-2.0-or-later
// Panel menu for workspace actions.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

export const Indicator = GObject.registerClass(
class SpacesIndicator extends PanelMenu.Button {
    _init(workspaces, session) {
        super._init(0.5, 'Spaces');
        this._workspaces = workspaces;
        this._session = session;
        this._label = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        this.label_actor = this._label; // screen readers read the current workspace
        this.add_child(this._label);
        // actions run while the menu is still open, so catch up once it closes
        this.menu.connect('open-state-changed', (_, open) => open || this._fill());
        this.connect('destroy', () => this._dialog?.destroy());
    }

    update() {
        this._label.text = this._workspaces.name(this._workspaces.activeIndex);
        // filled ahead of time: an empty PopupMenu refuses to open
        if (!this.menu.isOpen)
            this._fill();
    }

    _fill() {
        const ws = this._workspaces;
        const current = ws.activeIndex;
        this.menu.removeAll();

        for (let i = 0; i < ws.count; i++) {
            const workspace = ws.workspace(i);
            const item = this.menu.addAction(ws.name(i),
                () => workspace.activate(global.get_current_time()));
            item.setOrnament(i === current ? PopupMenu.Ornament.DOT : PopupMenu.Ornament.NONE);
        }
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const action = (label, enabled, run) =>
            this.menu.addAction(label, run).setSensitive(ws.active && enabled);
        action('New workspace', true, () => ws.create());
        action('Rename…', true, () => this.renameCurrent());
        action('Move left', current > 0, () => this.moveCurrent(-1));
        action('Move right', current < ws.count - 1, () => this.moveCurrent(1));
        action('Delete', ws.count > 1, () => this.deleteCurrent());

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const session = this._session;
        if (session.running) {
            this.menu.addAction('Stop restoring', () => session.stop());
        } else {
            this.menu.addAction('Save layout', () => this.saveLayout());
            action('Restore layout', session.exists, () => this.restoreLayout());
        }
    }

    saveLayout() {
        if (this._dialog)
            return;
        const save = () => {
            try {
                const {windows, unknown} = this._session.save();
                Main.notify('Spaces', !windows ? 'No windows are open, so nothing was saved.'
                    : `Saved ${windows} ${windows === 1 ? 'window' : 'windows'}.` +
                        (unknown ? ` ${unknown} belong to apps that cannot be reopened.` : ''));
            } catch (e) {
                Main.notifyError('Spaces could not save the layout', e.message);
            }
            this.update();
        };
        const previous = this._session.load();
        if (!previous) {
            save();
            return;
        }
        const when = new Date(previous.savedAt).toLocaleString();
        const count = previous.windows.length;
        const text = new St.Label({text: `The layout from ${when} (${count} ${count === 1 ? 'window' : 'windows'}) will be lost.`});
        this._open('Replace saved layout?', text, 'Replace', () => {
            this._dialog.close();
            save();
        });
    }

    restoreLayout() {
        if (!this._session.restore())
            Main.notify('Spaces', 'There is no readable saved layout.');
    }

    moveCurrent(step) {
        const i = this._workspaces.activeIndex;
        this._workspaces.move(i, i + step);
    }

    renameCurrent(index = this._workspaces.activeIndex) {
        const ws = this._workspaces;
        if (!ws.active || this._dialog)
            return;

        const target = ws.workspace(index);
        const entry = new St.Entry({text: ws.name(index), can_focus: true});
        const save = () => {
            // saving the untouched placeholder must not turn it into a fixed name
            const text = entry.text === `Workspace ${target.index() + 1}` ? '' : entry.text;
            ws.rename(target, text);
            this._dialog.close();
        };
        entry.clutter_text.connect('activate', save);
        this._open('Rename workspace', entry, 'Save', save, entry.clutter_text);
        entry.clutter_text.set_selection(0, -1);
    }

    deleteCurrent(index = this._workspaces.activeIndex) {
        const ws = this._workspaces;
        if (!ws.active || ws.count < 2 || this._dialog)
            return;

        const target = ws.workspace(index);
        const windows = target.list_windows()
            .filter(w => !w.skip_taskbar && !w.is_on_all_workspaces()).length;
        if (!windows) {
            ws.remove(index);
            return;
        }

        const destination = ws.name(index === 0 ? 1 : index - 1);
        const text = new St.Label({
            text: `${windows} ${windows === 1 ? 'window' : 'windows'} will move to “${destination}”.\n` +
                'No applications will be closed.',
        });
        // the dialog is modal, but re-read the position in case something else reordered
        this._open(`Delete “${ws.name(index)}”?`, text, 'Move and delete', () => {
            this._dialog.close();
            ws.remove(target.index());
        });
    }

    // without a focus target the first button, Cancel, gets it
    _open(title, body, confirmLabel, confirm, focus) {
        const dialog = new ModalDialog.ModalDialog();
        dialog.contentLayout.add_child(new St.Label({text: title, style: 'font-weight: bold;'}));
        dialog.contentLayout.add_child(body);
        dialog.addButton({label: 'Cancel', action: () => dialog.close(), key: Clutter.KEY_Escape});
        dialog.addButton({label: confirmLabel, action: confirm});
        dialog.connect('destroy', () => (this._dialog = null));
        this._dialog = dialog;
        if (focus)
            dialog.setInitialKeyFocus(focus);
        dialog.open();
    }
});
