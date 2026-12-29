// SPDX-License-Identifier: GPL-2.0-or-later
// A live picture of a window, with its dialogs, no larger than asked for.
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

export function preview(window, width, height) {
    const layout = new Shell.WindowPreviewLayout();
    const actor = new Clutter.Actor({layout_manager: layout, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
    layout.add_window(window);
    window.foreach_transient(child => {
        if (child.is_attached_dialog())
            layout.add_window(child);
        return true;
    });
    const box = layout.bounding_box;
    const scale = Math.min(1, width / box.get_width(), height / box.get_height());
    actor.set_size(Math.round(box.get_width() * scale), Math.round(box.get_height() * scale));
    return actor;
}

export const titleOf = window =>
    window.title || Shell.WindowTracker.get_default().get_window_app(window)?.get_name() || 'Window';

// icon and title in one line
export function caption(window, width) {
    const box = new St.BoxLayout({style_class: 'sp-tiling-caption', width, x_align: Clutter.ActorAlign.CENTER});
    const icon = Shell.WindowTracker.get_default().get_window_app(window)?.create_icon_texture(16);
    if (icon)
        box.add_child(icon);
    const label = new St.Label({style_class: 'sp-text', text: titleOf(window), y_align: Clutter.ActorAlign.CENTER});
    label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    box.add_child(label);
    return box;
}
