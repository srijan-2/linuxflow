// SPDX-License-Identifier: GPL-2.0-or-later
// The real preferences window in a process of its own, which opens one page after the other.
// usage: gjs -m prefs-client.js <extension directory> [module]; the window title says which page is showing.
// With a module, only the page of that one, which stays open.
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

Gio.Resource.load('/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource')._register();
const dir = Gio.File.new_for_path(System.programArgs[0]);
const {default: Preferences} = await import(dir.get_child('prefs.js').get_uri());
const [, bytes] = dir.get_child('metadata.json').load_contents(null);
const metadata = {...JSON.parse(new TextDecoder().decode(bytes)), dir, path: dir.get_path()};

Adw.init();
const loop = new GLib.MainLoop(null, false);
const [, only] = System.programArgs;
const window = new Adw.PreferencesWindow(only ? {} : {default_width: 720, default_height: 900});
window.connect('close-request', () => (loop.quit(), false));
new Preferences(metadata).fillPreferencesWindow(window);
window.present();

const items = model => Array.from({length: model.get_n_items()}, (_, i) => model.get_item(i));
const all = widget => [widget, ...items(widget.observe_children()).flatMap(all)];
const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (r(), false)));
const gear = title => all(window).find(w => w instanceof Gtk.Button && w.tooltip_text === `${title} settings`);
(async () => {
    if (only) {
        await sleep(1000);
        gear(only).emit('clicked');
        const page = all(window).find(w => w instanceof Adw.NavigationPage && w.title === only);
        page.connect('shown', () => (window.title = `page ${only}`)); // it has stopped sliding in: a click now lands on it
        return;
    }
    window.title = 'page main';
    await sleep(2500);
    const pages = items(window.visible_page.get_parent().get_pages()).map(p => p.child);
    for (const page of pages.slice(1)) {
        window.visible_page = page;
        window.title = `page ${page.title}`;
        await sleep(2500);
    }
    for (const button of all(window).filter(w => w instanceof Gtk.Button && w.icon_name === 'emblem-system-symbolic')) {
        const name = button.tooltip_text.replace(' settings', '');
        button.emit('clicked');
        window.title = `page ${name}`;
        await sleep(2500);
        window.pop_subpage();
        await sleep(500);
    }
    window.title = 'page end';
})().catch(e => {
    logError(e);
    loop.quit();
});
await loop.runAsync();
