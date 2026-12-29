// SPDX-License-Identifier: GPL-2.0-or-later
// Panel menu for workspace actions.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Dialog from 'resource:///org/gnome/shell/ui/dialog.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {cleanName} from './layout.js';
import {savedText} from './store.js';

const count = windows => `${windows} ${windows === 1 ? 'window' : 'windows'}`;
const when = iso => savedText(iso, '%-d %B at %H:%M') || 'an unknown day';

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
        session.watch(() => this.update()); // renamed, deleted or imported in the preferences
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

        this._fillProfiles();
    }

    _fillProfiles() {
        const session = this._session;
        const menu = this.menu;
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Profiles'));
        const add = (to, label, run, enabled = this._workspaces.active) => {
            const item = to.addAction(label, run);
            item.label.style = 'max-width: 18em;'; // names can be long
            item.setSensitive(enabled);
        };
        if (session.running) {
            menu.addAction('Stop restoring', () => session.stop());
            return;
        }
        const {current} = session;
        const profiles = session.profiles();
        const mine = profiles.find(p => p.id === current);
        const others = profiles.filter(p => p.id !== current);
        if (mine)
            add(menu, `Restore “${mine.name}”`, () => this.restoreLayout());
        if (others.length) {
            const more = new PopupMenu.PopupSubMenuMenuItem('Switch to');
            others.forEach(p => add(more.menu, p.name, () => this.restoreLayout(p.id)));
            menu.addMenuItem(more);
        }
        if (mine)
            add(menu, `Save “${mine.name}”…`, () => this.saveLayout(), true);
        add(menu, mine ? 'Save as…' : 'Save as profile…', () => this.saveAs(), true);
    }

    // over the profile with this id, which asks; the most recently used one by default
    saveLayout(id = this._session.current) {
        const profile = this._session.profiles().find(p => p.id === id);
        if (!profile) {
            this._save();
            return;
        }
        this._open(`Replace “${profile.name}”?`,
            `What was saved on ${when(profile.savedAt)} (${count(profile.windows)}) will be lost.`,
            'Replace', () => {
                this._dialog.close();
                this._save(id);
            });
    }

    saveAs() {
        const entry = new St.Entry({hint_text: 'Name', can_focus: true});
        const save = () => {
            const name = cleanName(entry.text);
            if (!name) {
                entry.grab_key_focus();
                return;
            }
            this._dialog.close();
            const same = this._session.profiles().find(p => p.name === name);
            if (same)
                this.saveLayout(same.id);
            else
                this._save(undefined, name);
        };
        entry.clutter_text.connect('activate', save);
        this._open('Save as profile',
            'Keeps workspaces, apps and window places. Documents, tabs and running commands are not kept.',
            'Save', save, entry);
    }

    _save(id, name) {
        try {
            const {windows, unknown} = this._session.save(id, name);
            Main.notify('Spaces', !windows ? 'No windows are open, so nothing was saved.'
                : `Saved ${count(windows)}.` +
                    (unknown ? ` ${unknown} belong to apps that cannot be reopened.` : ''));
        } catch (e) {
            Main.notifyError('Spaces could not save the profile', e.message);
        }
        this.update();
    }

    restoreLayout(id) {
        if (!this._session.restore(id))
            Main.notify('Spaces', 'There is no readable saved profile.');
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
            if (ws.nameOf(target) !== null) // it may have gone meanwhile, as one made for a fullscreen window does
                ws.rename(target, entry.text === `Workspace ${target.index() + 1}` ? '' : entry.text);
            this._dialog.close();
        };
        entry.clutter_text.connect('activate', save);
        this._open('Rename workspace', null, 'Save', save, entry);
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
        const text = `${count(windows)} will move to “${destination}”.\nNo applications will be closed.`;
        // the dialog is modal, but re-read the position in case something else reordered
        this._open(`Delete “${ws.name(index)}”?`, text, 'Move and delete', () => {
            this._dialog.close();
            if (ws.nameOf(target) !== null)
                ws.remove(target.index());
        });
    }

    // without an entry the first button, Cancel, gets the focus
    _open(title, description, confirmLabel, confirm, entry) {
        this._dialog?.close();
        const dialog = new ModalDialog.ModalDialog();
        dialog.contentLayout.add_child(new Dialog.MessageDialogContent({title, description}));
        if (entry)
            dialog.contentLayout.add_child(entry);
        dialog.addButton({label: 'Cancel', action: () => dialog.close(), key: Clutter.KEY_Escape});
        dialog.addButton({label: confirmLabel, action: confirm});
        // one can follow another, which is still fading out
        dialog.connect('destroy', () => {
            if (this._dialog === dialog)
                this._dialog = null;
        });
        this._dialog = dialog;
        if (entry)
            dialog.setInitialKeyFocus(entry.clutter_text);
        dialog.open();
    }
});
