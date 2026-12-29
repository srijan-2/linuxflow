// Control: shared start-up for the control tests, then switches, lifecycle and settings that are broken.
// run: GLASS=0
// expect: control osd could not start
// run: GLASS=1
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {check, env, log, mock, pointer, press, shot, sleep, spaces, until} from '../harness/lib.js';

export const prefix = `control${env('GLASS')[0] === '1' ? '-glass' : ''}`;
export const part = (ext, name) => ext._modules.get('control')?._parts.get(name);

// Spaces with Control (and Glass when asked), only these control parts on. Returns the extension.
export async function start(parts) {
    const ext = await spaces('control', ...env('GLASS')[0] === '1' ? ['glass'] : []);
    const settings = ext._modules.get('control')._settings;
    for (const key of ['focus', 'battery', 'media', 'osd', 'grouping', 'history', 'devices'])
        settings.set_boolean(key, parts.includes(key));
    await sleep(300);
    check(`Glass is ${env('GLASS')[0] === '1' ? 'on' : 'off'}`, !!ext._modules.get('glass') === (env('GLASS')[0] === '1'));
    check('control starts', !ext._modules.errors.size && parts.every(p => part(ext, p)), JSON.stringify([...ext._modules.errors]));
    return ext;
}

const banners = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
const quick = () => Main.panel.statusArea.quickSettings;
const ended = () => Main.messageTray.getSources().flatMap(s => s.notifications).filter(n => n.title === 'Focus ended').length;

export async function run({openWindow, windows}) {
    Main.overview.hide();
    const ext = await start(['focus']);
    const settings = ext._modules.get('control')._settings;
    const focus = part(ext, 'focus');
    const toggle = focus._toggle;

    // I2: on, with the old setting kept
    banners.set_boolean('show-banners', true);
    toggle.emit('clicked', 1);
    check('the button turns focus on and Do Not Disturb with it', focus.active && !banners.get_boolean('show-banners') &&
        settings.get_string('focus-saved') === 'banners-on' && focus._mark.visible && toggle.checked);
    check('a quiet mark shows in the panel', focus._indicator.visible);
    toggle.emit('clicked', 1);
    check('and off again, as it was', !focus.active && banners.get_boolean('show-banners') && settings.get_string('focus-saved') === '');
    banners.set_boolean('show-banners', false); // already in Do Not Disturb before
    focus.start('25min');
    const until25 = settings.get_int64('focus-until');
    check('25 minutes', Math.abs(until25 - Date.now() - 25 * 60000) < 5000 && focus.active);
    quick().menu.open();
    toggle.menu.open();
    await sleep(600);
    check('the chosen length has a check mark', toggle._items.get('25min')._ornament === PopupMenu.Ornament.CHECK);
    await shot(`${prefix}-focus-menu`);
    toggle.menu.close();
    quick().menu.close();
    focus.stop();
    check('Do Not Disturb that was on stays on', !banners.get_boolean('show-banners') && ended() === 0);

    // a lock disables the module and enables it again: nothing is lost
    banners.set_boolean('show-banners', true);
    focus.start('1h');
    const until1h = settings.get_int64('focus-until');
    ext._settings.set_boolean('module-control', false);
    await sleep(300);
    check('off: Do Not Disturb is as it was, the end is remembered', settings.get_boolean('focus-active') &&
        banners.get_boolean('show-banners') && settings.get_int64('focus-until') === until1h);
    ext._settings.set_boolean('module-control', true);
    await sleep(500);
    check('on again: still focused, same end', part(ext, 'focus').active && !banners.get_boolean('show-banners') &&
        settings.get_string('focus-saved') === 'banners-on' && settings.get_int64('focus-until') === until1h);
    ext._modules._stop('control');
    ext._modules._giveBack('control'); // what the next login does after a crash
    check('off after a crash: Do Not Disturb is as it was', banners.get_boolean('show-banners') && settings.get_string('focus-saved') === '');
    ext._modules._sync('control');
    await sleep(500);
    Main.sessionMode.pushMode('unlock-dialog');
    await sleep(300);
    check('locked: stays quiet', !ext._modules && !banners.get_boolean('show-banners') && settings.get_string('focus-saved') === 'banners-on');
    Main.sessionMode.popMode('unlock-dialog');
    await until(() => ext._modules?.get('control'), 3000);
    await sleep(500);
    check('unlocked: still focused, same end', part(ext, 'focus').active && !banners.get_boolean('show-banners') &&
        settings.get_int64('focus-until') === until1h);

    // it ended while nobody was looking (logout, crash): restored once, announced once
    ext._settings.set_boolean('module-control', false);
    await sleep(300);
    settings.set_int64('focus-until', Date.now() - 1000);
    ext._settings.set_boolean('module-control', true);
    await sleep(600);
    check('an end in the past is carried out at the next start', !part(ext, 'focus').active && banners.get_boolean('show-banners'));
    check('and announced once', ended() === 1, ended());
    ext._settings.set_boolean('module-control', false);
    await sleep(200);
    ext._settings.set_boolean('module-control', true);
    await sleep(500);
    check('not again', ended() === 1, ended());

    // the timer
    const f = part(ext, 'focus');
    f.start('25min');
    settings.set_int64('focus-until', Date.now() + 1500);
    check('it ends by itself at the time', await until(() => !f.active, 6000) && banners.get_boolean('show-banners'));
    check('with one announcement', await until(() => ended() === 2, 2000), ended());

    // the user turns Do Not Disturb off: that is the end, their choice stands
    f.start('manual');
    banners.set_boolean('show-banners', true);
    await sleep(300);
    check('switching Do Not Disturb off ends focus without announcing', !f.active && banners.get_boolean('show-banners') && ended() === 2);

    // broken values
    settings.set_string('focus-length', 'nonsense');
    f.start();
    check('an unknown length is until it is turned off', f.active && settings.get_int64('focus-until') === 0 && settings.get_string('focus-length') === 'manual');
    settings.set_int64('focus-until', -5);
    ext._settings.set_boolean('module-control', false);
    await sleep(200);
    ext._settings.set_boolean('module-control', true);
    await sleep(500);
    check('a negative end is an end', !part(ext, 'focus').active && banners.get_boolean('show-banners'));
    settings.set_string('focus-saved', 'junk');
    part(ext, 'focus').start('manual');
    settings.set_string('focus-saved', 'junk');
    part(ext, 'focus').stop();
    check('an unknown saved state: ends all the same, with notifications', !part(ext, 'focus').active && banners.get_boolean('show-banners'));
    part(ext, 'focus').start('manual');
    settings.set_int64('focus-until', Number.MAX_SAFE_INTEGER);
    await sleep(200);
    check('a far end is fine', part(ext, 'focus').active);

    // dimming
    settings.set_boolean('focus-dim', true);
    openWindow('one');
    openWindow('two');
    await until(() => windows().length >= 2 && windows().every(w => w.get_frame_rect().width), 10000);
    await sleep(1200);
    const [a, b] = windows();
    a.activate(global.get_current_time());
    await until(() => global.display.focus_window === a);
    await sleep(300);
    const dimmed = w => !!w.get_compositor_private().get_effect('sp-focus-dim');
    check('the window in use is clear, the other is dimmed', !dimmed(a) && dimmed(b), `${dimmed(a)} ${dimmed(b)}`);
    await shot(`${prefix}-focus-dim`);
    b.activate(global.get_current_time());
    await sleep(600);
    check('it follows the focus', dimmed(a) && !dimmed(b));
    settings.set_boolean('focus-dim', false);
    await sleep(200);
    check('off with the setting', !dimmed(a) && !dimmed(b));
    settings.set_boolean('focus-dim', true);
    await sleep(200);
    ext._settings.set_boolean('module-control', false);
    await sleep(300);
    check('and with the module', !dimmed(a) && !dimmed(b));
    settings.set_boolean('focus-active', false);
    windows().forEach(w => w.delete(global.get_current_time()));
    banners.set_boolean('show-banners', true);
    await until(() => !windows().length);

    await battery();
    await devices();
    await lifecycle();
}

async function battery() {
    const ext = await start(['battery']);
    const item = part(ext, 'battery')._item;
    check('battery details appear', await until(() => item.visible, 5000));
    check('time left, power and health', item.title === '2 h 30 min left' && item.subtitle === '9.5 W out · Health 83 %', `${item.title} | ${item.subtitle}`);
    const device = '/org/freedesktop/UPower/devices/DisplayDevice';
    const iface = 'org.freedesktop.UPower.Device';
    mock(device, iface, 'State', GLib.Variant.new_uint32(1));
    mock(device, iface, 'TimeToFull', GLib.Variant.new_int64(5400));
    check('it follows UPower\'s signals: charging', await until(() => item.title === '1 h 30 min to full', 3000), item.title);
    quick().menu.open();
    await sleep(600);
    await shot(`${prefix}-battery`);
    quick().menu.close();
    mock(device, iface, 'EnergyFullDesign', GLib.Variant.new_double(0));
    check('no design capacity, no health', await until(() => !item.subtitle.includes('Health'), 3000), item.subtitle);
    mock(device, iface, 'IsPresent', GLib.Variant.new_boolean(false));
    check('hidden without a battery', await until(() => !item.visible, 3000));
    mock(device, iface, 'IsPresent', GLib.Variant.new_boolean(true));
    mock(device, iface, 'EnergyFullDesign', GLib.Variant.new_double(60));
    mock(device, iface, 'State', GLib.Variant.new_uint32(2));
    await until(() => item.visible, 3000);
    // turned off at once: the answer from the bus must not land on a dead item
    part(ext, 'battery').disable();
    ext._modules.get('control')._parts.delete('battery');
}

// GNOME has no sound card in here: the menu behind the slider gets stand-ins of the same kind
async function devices() {
    const ext = await start(['devices', 'osd']);
    const slider = quick()._volumeOutput?._output;
    check('the volume slider is where Control expects it', !!slider?._deviceItems);
    const saved = slider._deviceItems;
    const make = (name, icon, on) => {
        const item = new PopupMenu.PopupImageMenuItem(name, new Gio.ThemedIcon({name: icon}));
        item.setOrnament(on ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);
        item.connect('activate', () => {
            slider._deviceItems.forEach(i => i.setOrnament(i === item ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE));
        });
        return item;
    };
    slider._deviceItems = new Map([[1, make('Speakers', 'audio-speakers-symbolic', true)],
        [2, make('Headphones – Bluetooth', 'audio-headphones-symbolic', false)]]);
    const active = () => [...slider._deviceItems.values()].find(i => i._ornament === PopupMenu.Ornament.CHECK).label.text;
    const devices = part(ext, 'devices');
    check('next output switches and names it', devices.next('output') === 'Headphones – Bluetooth' && active() === 'Headphones – Bluetooth');
    await sleep(300);
    const pill = part(ext, 'osd')._pills[0];
    check('the display names the new device', pill.visible && pill._label.text === 'Headphones – Bluetooth', pill._label.text);
    await shot(`${prefix}-devices`);
    await press(Clutter.KEY_Control_L, Clutter.KEY_Super_L, Clutter.KEY_o);
    check('the shortcut goes on, round to the first', await until(() => active() === 'Speakers', 2000), active());
    const indicator = quick()._volumeOutput._indicator;
    indicator.set({visible: true, icon_name: 'audio-volume-high-symbolic'});
    await sleep(300);
    await pointer.click(300, 600); // the first press of a new virtual mouse does not arrive
    await pointer.click(...pointer.center(indicator), Clutter.BUTTON_MIDDLE);
    check('a middle click on the volume icon does the same', await until(() => active() === 'Headphones – Bluetooth', 2000), active());
    await pointer.click(...pointer.center(indicator));
    check('and a left click only opens the panel', active() === 'Headphones – Bluetooth' && quick().menu.isOpen);
    quick().menu.close();
    slider._deviceItems = new Map([[1, make('Only one', 'audio-speakers-symbolic', true)]]);
    check('with one device there is nothing to switch to', devices.next('output') === null);
    await sleep(300);
    check('and the display says so', part(ext, 'osd')._pills[0]._label.text === 'No other sound output');
    check('inputs: none shown, no error', part(ext, 'devices').next('input') === null);
    slider._deviceItems = saved;
}

// 20 times on and off: no actor, signal handler, shortcut or override stays
async function lifecycle() {
    const ext = await start(['focus', 'battery', 'media', 'osd', 'grouping', 'history', 'devices']);
    await sleep(800);
    // GNOME fills its app grid once, whenever it finds the time, so that does not count
    const count = actor => actor === Main.overview._overview.controls.appDisplay ? 0 : 1 + actor.get_children().reduce((n, c) => n + count(c), 0);
    const size = () => [count(Main.uiGroup), quick().menu._grid.get_n_children(), St.ThemeContext.get_for_stage(global.stage).get_theme().get_custom_stylesheets().length];
    const tally = () => {
        const m = {};
        const walk = (a, path) => {
            if (a === Main.overview._overview.controls.appDisplay)
                return;
            m[path] = (m[path] ?? 0) + 1;
            a.get_children().forEach(c => walk(c, `${path}>${c.constructor.name}${c.style_class ? `.${c.style_class.split(' ')[0]}` : ''}`));
        };
        walk(Main.uiGroup, 'ui');
        return m;
    };
    const before = size();
    const tallyBefore = tally();
    for (let i = 0; i < 20; i++) {
        ext._settings.set_boolean('module-control', false);
        await sleep(30);
        if (i === 0) {
            check('off: GNOME\'s display methods are its own again', !Object.hasOwn(Main.osdWindowManager, 'show'));
        }
        ext._settings.set_boolean('module-control', true);
        await sleep(60);
    }
    await sleep(800);
    const after = size();
    const ok = after[0] <= before[0] && after[1] === before[1] && after[2] === before[2];
    check('20 rounds leave nothing behind', ok, `${before} -> ${after}`);
    if (!ok) {
        const now = tally();
        Object.keys(now).filter(k => now[k] !== (tallyBefore[k] ?? 0)).slice(0, 12).forEach(k => log('grew', k.slice(-160), tallyBefore[k] ?? 0, now[k]));
    }
    check('all parts running', ['focus', 'battery', 'media', 'osd', 'grouping', 'history', 'devices'].every(p => part(ext, p)));
    // one part cannot start: the others carry on
    const control = ext._modules.get('control');
    control._settings.set_boolean('osd', false);
    Main.osdWindowManager.show = null;
    control._settings.set_boolean('osd', true);
    await sleep(300);
    delete Main.osdWindowManager.show;
    check('a part that cannot start is left out and the rest runs', !part(ext, 'osd') && !!part(ext, 'focus') && !!part(ext, 'media'));
    control._settings.set_boolean('osd', false);
}
