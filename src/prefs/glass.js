// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

export function fill(page, settings, window, main) {
    const look = new Adw.PreferencesGroup({title: 'Look'});
    page.add(look);
    const toggle = (group, key, title, subtitle) => {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(row);
    };
    toggle(look, 'surfaces', 'Restyle GNOME', 'Panel, menus, messages, dialogs and app switchers get the look of Spaces');
    toggle(look, 'blur', 'Blur', 'Softens what is behind surfaces. Off, they become more solid instead');
    toggle(look, 'adaptive-panel', 'Clear panel', 'See-through over the wallpaper, solid when a window reaches it');

    const opacity = new Adw.ActionRow({title: 'Opacity', subtitle: 'How solid or tinted surfaces are'});
    const scale = new Gtk.Scale({
        adjustment: new Gtk.Adjustment({lower: 0.5, upper: 1, step_increment: 0.05, page_increment: 0.1}),
        digits: 2, width_request: 200, valign: Gtk.Align.CENTER, hexpand: false,
    });
    main.bind('surface-opacity', scale.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
    opacity.add_suffix(scale);
    opacity.activatable_widget = scale;
    look.add(opacity);

    const material = new Adw.PreferencesGroup({title: 'Material', description: 'Power saver switches to the frosted glass'});
    page.add(material);
    toggle(material, 'optical', 'Optical glass', 'Bends and lights what is behind it. Off, it is only frosted');
    for (const [key, title, upper, step] of [['intensity', 'Intensity', 1.5, 0.05], ['refraction', 'Refraction', 1.5, 0.05],
        ['highlights', 'Edge highlights', 1.5, 0.05], ['frost', 'Blur', 48, 1]]) {
        const row = new Adw.ActionRow({title});
        const slider = new Gtk.Scale({
            adjustment: new Gtk.Adjustment({lower: 0, upper, step_increment: step, page_increment: step * 2}),
            digits: step < 1 ? 2 : 0, width_request: 200, valign: Gtk.Align.CENTER, hexpand: false,
        });
        settings.bind(key, slider.adjustment, 'value', Gio.SettingsBindFlags.DEFAULT);
        settings.bind('optical', row, 'sensitive', Gio.SettingsBindFlags.GET);
        row.add_suffix(slider);
        row.activatable_widget = slider;
        material.add(row);
    }

    const colour = new Adw.PreferencesGroup({title: 'Accent', description: 'The one light that marks what is active'});
    page.add(colour);
    toggle(colour, 'wallpaper-accent', 'From the wallpaper', 'Follows the picture. A grey one keeps the colour of GNOME');

    const own = new Adw.ActionRow({title: 'My own colour', subtitle: 'Used instead of the wallpaper’s. Adjusted where it would be hard to see'});
    const reset = new Gtk.Button({
        icon_name: 'edit-undo-symbolic', tooltip_text: 'Back to automatic', valign: Gtk.Align.CENTER, css_classes: ['flat'],
    });
    reset.connect('clicked', () => main.reset('accent'));
    const button = new Gtk.ColorDialogButton({
        dialog: new Gtk.ColorDialog({title: 'Accent colour', with_alpha: false}), valign: Gtk.Align.CENTER,
    });
    const show = () => {
        const rgba = new Gdk.RGBA();
        const set = rgba.parse(main.get_string('accent'));
        reset.sensitive = main.get_string('accent') !== '';
        button.opacity = set ? 1 : 0.5;
        if (set && !rgba.equal(button.rgba))
            button.rgba = rgba;
    };
    show();
    const changed = main.connect('changed::accent', show);
    button.connect('notify::rgba', () => {
        const hex = [button.rgba.red, button.rgba.green, button.rgba.blue]
            .map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
        if (main.get_string('accent') !== `#${hex}`)
            main.set_string('accent', `#${hex}`);
    });
    page.connect('destroy', () => main.disconnect(changed));
    own.add_suffix(reset);
    own.add_suffix(button);
    own.activatable_widget = button;
    colour.add(own);
}
