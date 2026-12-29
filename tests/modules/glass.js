// The Glass module: one look for GNOME's surfaces, blur, adaptive panel, accent from the wallpaper.
// run: KILL=420
// run: SIZE=1280x720
// expect: no colours from the wallpaper
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {BoxPointer} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Dialog from 'resource:///org/gnome/shell/ui/dialog.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import {QuickMenuToggle, QuickSlider, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {check, film, frameTimes, log, press, shot, sleep, SPACES, spaces, toggle, type, until} from '../harness/lib.js';

const PICTURES = '/usr/share/backgrounds';
const COLOURFUL = `${PICTURES}/Rainbow_lightbulb_by_Daniel_Micallef.png`;
const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
let prefix = 'glass-gnome';

// Ubuntu's session mode, as in the real session, without the extensions that come with it
function yaru() {
    Object.assign(Main.sessionMode, {
        stylesheetName: 'Yaru/gnome-shell.css', colorScheme: 'prefer-light',
        themeResourceName: 'theme/Yaru/gnome-shell-theme.gresource',
    });
    Main.reloadThemeResource();
    prefix = 'glass-yaru';
}

function wallpaper(path) {
    for (const key of ['picture-uri', 'picture-uri-dark'])
        background.set_string(key, `file://${path}`);
}

async function look(scheme, contrast = false) {
    desktop.set_string('gtk-theme', scheme === 'dark' ? 'Yaru-dark' : 'Yaru');
    desktop.set_string('color-scheme', `prefer-${scheme}`);
    a11y.set_boolean('high-contrast', contrast);
    await sleep(700);
}

// every sp-* component in every state
async function sheet(name) {
    const STATES = ['', 'hover', 'active', 'focus', 'checked', 'insensitive', 'selected'];
    const page = new St.Widget({layout_manager: new Clutter.GridLayout({column_spacing: 14, row_spacing: 12})});
    const grid = page.layout_manager;
    const label = (text, style_class = 'sp-small') => new St.Label({text, style_class, y_align: Clutter.ActorAlign.CENTER});
    const surface = new St.Widget({style_class: 'sp-surface', style: 'padding: 16px;', layout_manager: new Clutter.BinLayout()});
    surface.add_child(page);
    STATES.forEach((s, i) => grid.attach(label(s || 'normal'), i + 1, 0, 1, 1));
    const make = {
        'sp-button': () => new St.Button({style_class: 'sp-button', label: 'Button', can_focus: true}),
        'sp-row': () => {
            const row = new St.BoxLayout({style_class: 'sp-row', reactive: true});
            row.add_child(new St.Icon({icon_name: 'folder-symbolic', icon_size: 16}));
            row.add_child(new St.Label({text: 'Row', y_align: Clutter.ActorAlign.CENTER}));
            return row;
        },
        'sp-entry': () => new St.Entry({style_class: 'sp-entry', text: 'Entry', width: 110, reactive: true}),
        'sp-chip': () => label('Chip', 'sp-chip'),
        'sp-badge': () => label('3', 'sp-badge'),
        'sp-card': () => label('Card', 'sp-card'),
    };
    Object.entries(make).forEach(([cls, build], row) => {
        grid.attach(label(cls), 0, row + 1, 1, 1);
        STATES.forEach((state, i) => {
            const actor = build();
            if (state === 'insensitive')
                actor.reactive = false;
            actor.set({x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.CENTER, x_expand: false});
            if (state)
                actor.add_style_pseudo_class(state);
            grid.attach(actor, i + 1, row + 1, 1, 1);
        });
    });
    const text = new St.BoxLayout({vertical: true, style: 'spacing: 8px;'});
    text.add_child(label('sp-display 09:41', 'sp-display'));
    text.add_child(label('sp-title: Smoked glass', 'sp-title'));
    text.add_child(label('sp-text: body text on the surface', 'sp-text'));
    text.add_child(label('sp-soft: secondary text', 'sp-soft'));
    text.add_child(label('sp-small: captions', 'sp-small'));
    text.add_child(label('sp-accent: the accent', 'sp-accent'));
    text.add_child(new St.Widget({style_class: 'sp-separator'}));
    text.add_child(new St.Widget({style_class: 'sp-lume', width: 24, height: 3, x_align: Clutter.ActorAlign.START}));
    const surfaces = ['sp-surface', 'sp-surface-raised', 'sp-surface-low'].map(cls => {
        const box = new St.Widget({style_class: cls, width: 170, height: 110, layout_manager: new Clutter.BinLayout()});
        box.add_child(new St.Label({text: cls, style_class: 'sp-text', x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER}));
        return box;
    });
    const textCard = new St.Widget({style_class: 'sp-surface', style: 'padding: 16px;', layout_manager: new Clutter.BinLayout()});
    textCard.add_child(text);
    const theme = Main.extensionManager.lookup(SPACES).stateObj._theme;
    const all = [surface, textCard, ...surfaces];
    all.forEach(a => {
        Main.uiGroup.add_child(a);
        theme.backdrop(a);
    });
    surface.set_position(40, 60);
    textCard.set_position(40, 460);
    surfaces.forEach((s, i) => s.set_position(440 + i * 200, 460));
    await sleep(500);
    await shot(`${prefix}-sheet-${name}`);
    all.forEach(a => a.destroy());
}

// There is no sound card, network or battery menu in here, so quick settings get stand-ins of each kind
function addSamples() {
    const indicator = new SystemIndicator();
    const slider = new QuickSlider({iconName: 'audio-volume-high-symbolic', menuEnabled: true});
    slider.slider.value = 0.6;
    const wifi = new QuickMenuToggle({title: 'Wi-Fi', subtitle: 'Harbour', iconName: 'network-wireless-symbolic', toggleMode: true, checked: true});
    wifi.menu.setHeader('network-wireless-symbolic', 'Wi-Fi');
    wifi.menu.addMenuItem(new PopupMenu.PopupMenuItem('Harbour'));
    wifi.menu.addMenuItem(new PopupMenu.PopupSwitchMenuItem('Hotspot', true));
    wifi.menu.addMenuItem(new PopupMenu.PopupSwitchMenuItem('Metered', false));
    wifi.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    wifi.menu.addMenuItem(new PopupMenu.PopupMenuItem('All networks'));
    const power = new QuickMenuToggle({title: 'Power Mode', subtitle: 'Balanced', iconName: 'power-profile-balanced-symbolic'});
    power.menu.setHeader('power-profile-balanced-symbolic', 'Power Mode');
    power.menu.addMenuItem(new PopupMenu.PopupMenuItem('Balanced'));
    indicator.quickSettingsItems.push(slider);
    Main.panel.statusArea.quickSettings.addExternalIndicator(indicator, 2);
    const second = new SystemIndicator();
    second.quickSettingsItems.push(wifi, power);
    Main.panel.statusArea.quickSettings.addExternalIndicator(second);
}

function notify(title, body, buttons = []) {
    const source = new MessageTray.Source({title: 'Calendar', iconName: 'x-office-calendar-symbolic'});
    Main.messageTray.add(source);
    const notification = new MessageTray.Notification({source, title, body, urgency: MessageTray.Urgency.HIGH});
    buttons.forEach(b => notification.addAction(b, () => {}));
    source.addNotification(notification);
    return source;
}

// GNOME's own surfaces, one screenshot each
async function gallery(name, windows) {
    const {quickSettings, dateMenu} = Main.panel.statusArea;
    const take = (what, ms = 500) => sleep(ms).then(() => shot(`${prefix}-${name}-${what}`));
    quickSettings.menu.open();
    await take('quicksettings');
    const toggle = quickSettings.menu._grid.get_children().find(c => c.title === 'Wi-Fi');
    toggle?.menu.open(true);
    await take('quicksettings-menu', 800);
    quickSettings.menu.close();
    await sleep(300);

    const source = notify('Design review', 'Room 4, in ten minutes. Bring the glass samples and the notes from last week.', ['Snooze', 'Open']);
    await sleep(700);
    Main.messageTray._expandBanner?.(false);
    await take('banner', 600);
    Main.messageTray._hideNotification?.(false);
    await sleep(500);
    dateMenu.menu.open();
    await take('calendar');
    dateMenu.menu.close();
    source.destroy();
    await sleep(300);

    Main.osdWindowManager.show(-1, Gio.ThemedIcon.new('audio-volume-high-symbolic'), 'Speakers', 0.6, 1);
    await take('osd', 400);
    Main.osdWindowManager.hideAll();

    const dialog = new ModalDialog.ModalDialog({destroyOnClose: true});
    dialog.contentLayout.add_child(new Dialog.MessageDialogContent({
        title: 'Restart to finish the update?', description: 'Three apps are open. They come back afterwards.'}));
    const entry = new St.Entry({hint_text: 'Reason', can_focus: true});
    dialog.contentLayout.add_child(entry);
    dialog.setButtons([
        {label: 'Later', action: () => dialog.close(), key: Clutter.KEY_Escape},
        {label: 'Not now', action: () => {}},
        {label: 'Restart', action: () => {}, default: true}]);
    dialog.open();
    await take('dialog', 700);
    dialog.close();
    await sleep(400);

    if (windows) {
        const {AppSwitcherPopup} = await import('resource:///org/gnome/shell/ui/altTab.js');
        let popup = new AppSwitcherPopup();
        popup.connect('destroy', () => (popup = null)); // with no key held it closes by itself after a while
        popup.show(false, 'switch-applications', 0);
        popup._showImmediately();
        await take('switcher', 300);
        popup?.destroy();
        await sleep(200);
    }

    Main.layoutManager._bgManagers[0].backgroundActor._backgroundMenu?.open();
    await take('menu', 300);
    Main.layoutManager._bgManagers[0].backgroundActor._backgroundMenu?.close();
}

const cssName = colour => `rgb(${colour.map(Math.round).join()})`;
const colourOf = ({background_color: {red, green, blue, alpha}}) => ({red, green, blue, alpha});
const backdrops = (actor = global.stage) => (actor.name === 'sp-backdrop' ? 1 : 0) +
    actor.get_children().reduce((sum, child) => sum + backdrops(child), 0);
const sheets = () => St.ThemeContext.get_for_stage(global.stage).get_theme().get_custom_stylesheets()
    .filter(f => f.get_path().includes('spaces-theme')).length;
const clear = () => Main.panel.has_style_class_name('sp-panel-clear');

async function panelTests(windows) {
    const [first, second] = windows();
    second.move_frame(true, 700, 300);
    first.move_frame(true, 100, 300);
    check('panel clear with windows below it', await until(clear, 1000));
    // steps, not times: without a real screen the animation clock runs ahead of the wall clock
    const steps = new Set();
    const watch = Main.panel.connect('notify::background-color', () => steps.add(colourOf(Main.panel).alpha));
    first.maximize(3);
    check('solid under a maximised window', await until(() => !clear(), 2000));
    await sleep(500);
    Main.panel.disconnect(watch);
    const solid = colourOf(Main.panel).alpha;
    check('it fades to nearly opaque', solid >= 0.93 * 255 && steps.size > 3, `${solid} in ${steps.size} steps`);
    await shot(`${prefix}-panel-solid`);
    first.minimize();
    check('clear when it is minimised', await until(clear, 2000));
    first.unminimize();
    check('solid when it is back', await until(() => !clear(), 2000));
    first.change_workspace_by_index(1, true);
    check('clear when it is on another workspace', await until(clear, 2000));
    global.workspace_manager.get_workspace_by_index(1).activate(global.get_current_time());
    check('solid after switching to it', await until(() => !clear(), 2000));
    global.workspace_manager.get_workspace_by_index(0).activate(global.get_current_time());
    await sleep(400);
    first.change_workspace_by_index(0, true);
    first.unmaximize(3);
    first.move_frame(true, 100, 300);
    check('clear again', await until(clear, 2000));
    // dragged up to the panel by its title bar, a little to the right so that it does not maximise
    second.move_frame(true, 700, Main.panel.height);
    check('solid when a window touches it', await until(() => !clear(), 2000));
    second.move_frame(true, 700, 300);
    await until(clear, 2000);
    Main.overview.show();
    await sleep(800);
    check('no colour of its own in the overview', colourOf(Main.panel).alpha === 0);
    await shot(`${prefix}-overview`);
    await type('se');
    await sleep(1500);
    await shot(`${prefix}-search`);
    await press(Clutter.KEY_Escape);
    Main.overview.hide();
    await sleep(600);

    await film('glass-panel', async () => {
        first.maximize(3);
        await sleep(3000);
    }, {ms: 350});
    first.unmaximize(3);
    await until(clear, 2000);
}

async function accentTests(ext) {
    const theme = ext._theme;
    const settings = ext._settings;
    const native = () => theme._nativeAccent();
    check('accent from the wallpaper', /^#[0-9a-f]{6}$/.test(theme._accent) && theme._accent !== native(), theme._accent);
    let changes = 0;
    const id = theme.connect('changed', () => changes++);
    changes = 0;
    background.set_string('picture-options', 'scaled');
    await sleep(600);
    check('nothing is redone for the same picture', changes === 0, changes);
    background.set_string('picture-options', 'zoom');

    const before = theme._accent;
    const file = `${GLib.get_home_dir()}/wallpaper.png`;
    const make = colour => {
        const pixbuf = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 640, 360);
        pixbuf.fill(colour * 256 + 0xff);
        pixbuf.savev(file, 'png', [], []);
    };
    make(0x808080);
    wallpaper(file);
    check('a grey picture keeps the accent of GNOME', await until(() => theme._accent === null, 3000), theme._accent);
    make(0x2e8b57);
    check('a changed file is noticed', await until(() => theme._accent, 3000));
    log('green picture', theme._accent);
    settings.set_string('accent', '#e01b24');
    await sleep(200);
    check('my own colour wins', theme.tokens.accent[0] > theme.tokens.accent[1] * 1.5, theme.tokens.accent.join());
    settings.set_string('accent', 'red; } * { color: red');
    await sleep(200);
    check('a broken colour is ignored', theme.tokens.accent[1] > theme.tokens.accent[0], theme.tokens.accent.join());
    settings.reset('accent');

    GLib.file_set_contents(file, 'this is no picture');
    check('a broken picture keeps the accent of GNOME', await until(() => theme._accent === null, 3000), theme._accent);
    make(0x2e8b57);
    await until(() => theme._accent, 3000);
    wallpaper('/no/such/file.png');
    check('so does a missing one', await until(() => theme._accent === null, 3000), theme._accent);
    // one of our own: Ubuntu's has grey pictures at some times of the day
    make(0x2e8b57);
    const start = Object.entries({year: 2009, month: 8, day: 4, hour: 0, minute: 0, second: 0}).map(([k, v]) => `<${k}>${v}</${k}>`).join('');
    GLib.file_set_contents(`${GLib.get_home_dir()}/show.xml`, `<background><starttime>${start}</starttime>
        <static><duration>3600.0</duration><file>${file}</file></static></background>`);
    wallpaper(`${GLib.get_home_dir()}/show.xml`);
    check('a slideshow works', await until(() => theme._accent, 5000));
    log('slideshow', theme._accent);
    theme.disconnect(id);

    // the panel has to be readable on any of them
    for (const picture of ['Clouds_by_Tibor_Mokanszki.jpg', 'Monument_valley_by_orbitelambda.jpg', 'Northan_lights_by_mizuno.webp',
        'Province_of_the_south_of_france_by_orbitelambda.jpg', 'Fuji_san_by_amaral.png', 'ubuntu-wallpaper-d.png']) {
        const old = theme._accent;
        const start = GLib.get_monotonic_time();
        wallpaper(`${PICTURES}/${picture}`);
        await until(() => theme._accent !== old, 3000);
        const ms = Math.round((GLib.get_monotonic_time() - start) / 1000);
        await sleep(1200);
        log(picture, theme._accent, cssName(theme.tokens.accent), `${ms} ms`, JSON.stringify(colourOf(Main.panel)));
        await shot(`${prefix}-wall-${picture.slice(0, 6)}`);
    }
    wallpaper(COLOURFUL);
    await until(() => theme._accent === before, 3000);
}

async function measure(windows, settings) {
    const f = t => `median ${t.median.toFixed(2)} p95 ${t.p95.toFixed(2)} max ${t.max.toFixed(2)} ms (${t.frames})`;
    const {dateMenu} = Main.panel.statusArea;
    const mover = new St.Widget({width: 90, height: 90, style: 'background-color: #ff2020; border-radius: 45px;'});
    global.window_group.add_child(mover);
    for (const blur of [false, true]) {
        settings.set_boolean('blur', blur);
        await sleep(300);
        log(`blur ${blur}: open and close the calendar`, f(await frameTimes(async () => {
            for (let i = 0; i < 5; i++) {
                dateMenu.menu.open(~0);
                await sleep(250);
                dateMenu.menu.close(~0);
                await sleep(250);
            }
        })));
        dateMenu.menu.open();
        await sleep(300);
        const times = await frameTimes(async () => {
            let i = 0;
            const step = () => mover.set_position(700 + i++ % 300, 200);
            const id = global.stage.connect('after-paint', step);
            step();
            await sleep(2000);
            global.stage.disconnect(id);
        });
        log(`blur ${blur}: something moves behind the calendar`, f(times));
        check(`frames stay below 8 ms, blur ${blur}`, times.median < 8, f(times));
        dateMenu.menu.close();
        await sleep(300);
    }
    mover.destroy();
}

async function lifecycle(ext) {
    const settings = ext._settings;
    const glass = ext._getGlass ?? (() => ext._modules.get('glass'));
    const {quickSettings} = Main.panel.statusArea;
    const open = BoxPointer.prototype.open;
    settings.set_boolean('module-glass', false);
    await sleep(200);
    const stock = BoxPointer.prototype.open;
    const state = () => [sheets(), backdrops(), Main.uiGroup.get_n_children(), global.window_group.get_n_children(),
        global.window_group.width, clear(), Main.panel.background_color_set, ext._theme._accent, BoxPointer.prototype.open === stock].join();
    check('the menus were patched', open !== stock);
    const clean = state();
    log('off:', clean);
    check('nothing is left when off', clean.startsWith('1,0,') && clean.endsWith(',0,false,false,,true'), clean);
    await shot(`${prefix}-off`);
    for (let i = 0; i < 20; i++) {
        settings.set_boolean('module-glass', true);
        await sleep(i % 4 * 30); // also before the wallpaper has been read
        if (i % 2)
            quickSettings.menu.open(~0);
        await sleep(i % 3 * 40); // also while the menu is still opening
        settings.set_boolean('module-glass', false);
        quickSettings.menu.close();
    }
    await sleep(500);
    check('20 times on and off leaves nothing', state() === clean, state());
    check('no module is running', !glass());

    settings.set_boolean('module-glass', true);
    await sleep(500);
    quickSettings.menu.open(~0);
    await sleep(60);
    check('a menu has a backdrop', backdrops() === 1, backdrops());
    settings.set_boolean('module-glass', false);
    await sleep(400);
    check('switched off while a menu opens: the menu stays, plain', quickSettings.menu.isOpen && backdrops() === 0, backdrops());
    quickSettings.menu.close();
    settings.set_boolean('module-glass', true);
    await sleep(500);

    const own = ext._modules.get('glass')._settings;
    for (const [key, test] of [
        ['blur', () => global.window_group.width === 0 && !ext._theme.tokens.blur],
        ['surfaces', () => !new TextDecoder().decode(GLib.file_get_contents(sheetFile('native'))[1]).includes('popup-menu')],
        ['adaptive-panel', () => !clear() && !Main.panel.background_color_set],
        ['wallpaper-accent', () => ext._theme._accent === null]]) {
        own.set_boolean(key, false);
        check(`${key} can be off`, await until(test, 2000));
    }
    check('all off: only the shared stylesheet', sheets() === 1, sheets());
    ['blur', 'surfaces', 'adaptive-panel', 'wallpaper-accent'].forEach(key => own.reset(key));
    await sleep(800);
    check('and on again', sheets() === 2 && clear() && ext._theme._accent, `${sheets()} ${clear()}`);
}
const sheetFile = name => St.ThemeContext.get_for_stage(global.stage).get_theme().get_custom_stylesheets()
    .map(f => f.get_path()).find(p => p.includes(`spaces-theme/${name}`));

async function keyboardTests() {
    await press(Clutter.KEY_Super_L, Clutter.KEY_s);
    const {menu} = Main.panel.statusArea.quickSettings;
    check('Super+S opens quick settings', await until(() => menu.isOpen, 1000));
    await press(Clutter.KEY_Tab);
    await press(Clutter.KEY_Tab);
    await sleep(300);
    await shot(`${prefix}-focus`);
    await press(Clutter.KEY_Escape);
    check('Esc closes it', await until(() => !menu.isOpen, 1000));
}

export async function run({openWindow, windows}) {
    Main.overview.hide();
    yaru();
    wallpaper(COLOURFUL);
    await look('dark');
    openWindow('Harbour plan');
    await until(() => windows().length === 1);
    openWindow('Second window');
    await until(() => windows().length === 2);
    const ext = await spaces('glass');
    check('glass runs', !!ext._modules.get('glass'), [...ext._modules.errors.values()].join());
    check('the wallpaper is read', await until(() => ext._theme._accent, 3000));
    await sleep(500);
    addSamples();

    if (GLib.getenv('SIZE') === '1280x720') {
        prefix = 'glass-small';
        desktop.set_double('text-scaling-factor', 1.5);
        await sleep(500);
        await gallery('dark', true);
        desktop.set_boolean('enable-animations', false);
        const {menu} = Main.panel.statusArea.quickSettings;
        menu.open(~0);
        check('no animation: open at once', menu.actor.opacity === 255);
        await sleep(100);
        check('and with its backdrop', backdrops() === 1, backdrops());
        menu.close(~0);
        await sleep(100);
        check('closed at once', !menu._boxPointer.visible);
        return;
    }

    for (const [scheme, contrast] of [['dark', false], ['light', false], ['dark', true]]) {
        const name = contrast ? 'contrast' : scheme;
        await look(scheme, contrast);
        await gallery(name, true);
        await sheet(name);
        if (contrast)
            check('no blur in high contrast', !ext._theme.tokens.blur && ext._theme.tokens.alpha === 1);
    }
    await look('dark');
    await keyboardTests();
    await panelTests(windows);
    await accentTests(ext);
    await measure(windows, ext._modules.get('glass')._settings);
    await lifecycle(ext);

    // the same on GNOME's own theme
    Object.assign(Main.sessionMode, {stylesheetName: 'gnome-shell.css', colorScheme: 'prefer-dark',
        themeResourceName: 'gnome-shell-theme.gresource'});
    Main.reloadThemeResource();
    prefix = 'glass-gnome';
    await look('light');
    await gallery('light', true);
    await toggle(SPACES, false);
    check('nothing after disable', sheets() === 0 && backdrops() === 0 && global.window_group.width === 0);
}
