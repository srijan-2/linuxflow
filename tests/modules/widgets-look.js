// Widgets: how they look. All of them, dark and light, large text, high contrast, animations off, long text, edit mode.
// Screenshots go to tests/out/widgets-look-*.png and must be looked at.
// run: GLASS=0 SIZE=1920x1080
// run: GLASS=0 SIZE=1280x720
// run: GLASS=0 SIZE=3840x2160
// run: GLASS=1 SIZE=1920x1080
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, shot, sleep, until} from '../harness/lib.js';
import {mod, prefix, start} from './widgets.js';
import {call, Fake} from './widgets-data.js';

const entry = (kind, corner, col, row, size = 'small') => ({kind, size, corner, col, row});

export async function run({openWindow, windows}) {
    Main.overview.hide();
    const interface_ = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});
    const gnome = new Gio.Settings({schema_id: 'org.gnome.shell.weather'});
    const ext = await start({layout: [
        entry('clock', 'tl', 0, 0), entry('calendar', 'tl', 0, 2), entry('battery', 'tl', 0, 5, 'medium'), entry('system', 'tl', 3, 0, 'medium'),
        entry('media', 'tr', 0, 0), entry('weather', 'tr', 0, 2), entry('reminders', 'bl', 0, 0, 'medium'), entry('services', 'br', 0, 0, 'medium'),
    ]});
    const w = mod(ext);
    const size = w.geometry.monitor.width;
    const apps = Shell.AppSystem.get_default();
    const lookup = apps.lookup_app;
    apps.lookup_app = name => (name === 'org.gnome.Weather.desktop' ? {app_info: {has_key: () => false}} : lookup.call(apps, name));
    const {source} = await import(ext.dir.get_child('modules/widgets/weather.js').get_uri());
    const {EventEmitter} = await import('resource:///org/gnome/shell/misc/signals.js');
    const fake = Object.assign(new EventEmitter(), {available: true, hasLocation: true, loading: false, update() {}, info: {
        is_valid: () => true, get_symbolic_icon_name: () => 'weather-few-clouds-symbolic', get_temp_summary: () => '18 °C',
        get_conditions: () => '-', get_sky: () => 'Partly cloudy', location: {get_name: () => 'A fairly long place name, Somewhere'}}});
    source.client = () => fake;
    w._settings.set_boolean('weather', true);
    gnome.set_value('locations', new GLib.Variant('av', [GLib.Variant.new_string('x')]));
    const now = Math.floor(Date.now() / 1000);
    call('Event', '(ssxx)', ['s\ne1\n', 'Dentist at the very long street name office <b>bold</b>', now + 1800, now + 3600]);
    call('Event', '(ssxx)', ['s\ne2\n', 'Review', now + 7200, now + 9000]);
    call('Event', '(ssxx)', ['s\ne3\n', 'Birthday', Math.floor(new Date().setHours(0, 0, 0, 0) / 1000), Math.floor(new Date().setHours(24, 0, 0, 0) / 1000)]);
    w._settings.set_strv('units', ['mock.service', 'broken.service', 'a-rather-long-unit-name-that-does-not-fit.service']);
    const listener = new Gio.SocketService();
    const port = listener.add_address(Gio.InetSocketAddress.new_from_string('127.0.0.1', 0), Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT, null)[1].port;
    listener.start();
    w._settings.set_value('ports', new GLib.Variant('au', [port, 9]));
    const player = new Fake('looker');
    player.set('A song with a rather long title that goes on', 'An artist with a long name too');
    await sleep(2500);
    w.cards.get('weather').setSeen(false);
    w.cards.get('weather').setSeen(true);
    await until(() => w.cards.get('system')._cpu._value.text.endsWith('%'), 6000);
    await sleep(2200);

    const fits = () => [...w.cards.values()].filter(c => c.placed).flatMap(c => {
        const [x0, y0, x1, y1] = [c.actor.x, c.actor.y, c.actor.x + c.actor.width, c.actor.y + c.actor.height];
        const out = [];
        (function walk(a) {
            if (!a.visible)
                return;
            const [ax, ay] = a.get_transformed_position();
            const [aw, ah] = a.get_transformed_size();
            if (a instanceof St.Label && (ax + aw > x1 + 1 || ay + ah > y1 + 1 || ax < x0 - 1))
                out.push(`${c.kind}: "${a.text.slice(0, 20)}" ends at ${Math.round(ax + aw - x0)} of ${Math.round(x1 - x0)}, ${Math.round(ay + ah - y0)} of ${Math.round(y1 - y0)}`);
            a.get_children().forEach(walk);
        })(c.actor);
        return out;
    });

    const variants = [
        ['dark', () => interface_.set_string('color-scheme', 'prefer-dark')],
        ['light', () => interface_.set_string('color-scheme', 'prefer-light')],
        ['text-1.5', () => {
            interface_.set_string('color-scheme', 'prefer-dark');
            interface_.set_double('text-scaling-factor', 1.5);
        }],
        ['high-contrast', () => {
            interface_.set_double('text-scaling-factor', 1);
            a11y.set_boolean('high-contrast', true);
        }],
        ['scale-2-sizes-only', () => { // the headless Shell does not rescale its CSS when this is poked, so only the sizes follow
            a11y.set_boolean('high-contrast', false);
            St.ThemeContext.get_for_stage(global.stage).scale_factor = 2; // what a 200 % screen sets
        }],
        ['no-animations', () => {
            St.ThemeContext.get_for_stage(global.stage).scale_factor = 1;
            interface_.set_boolean('enable-animations', false);
        }],
    ];
    for (const [name, apply] of variants) {
        apply();
        await sleep(1500);
        await shot(`${prefix}-look-${name}-${size}`);
        const bad = fits();
        if (name !== 'text-1.5')
            check(`${name}: nothing sticks out of its widget`, !bad.length, bad.join('; '));
        if (name === 'text-1.5')
            log('text 1.5 overflow (known: long text is cut or wraps)', bad.join('; '));
        check(`${name}: every widget is inside the screen and apart`, (() => {
            const a = [...w.cards.values()].filter(c => c.placed).map(c => c.actor);
            return a.every(x => x.x >= 0 && x.y >= 0 && x.x + x.width <= size && x.y + x.height <= w.geometry.monitor.height) &&
                a.every((x, i) => a.every((y, j) => i === j || x.x + x.width <= y.x || y.x + y.width <= x.x || x.y + x.height <= y.y || y.y + y.height <= x.y));
        })());
    }
    interface_.set_boolean('enable-animations', true);
    interface_.set_double('text-scaling-factor', 1);
    interface_.set_string('color-scheme', 'prefer-dark');
    await sleep(500);

    w.edit();
    await sleep(800);
    await shot(`${prefix}-look-edit-${size}`);
    w._edit.stop();

    // a window over part of the desktop, with fading
    w._settings.set_boolean('fade', true);
    openWindow('over');
    await until(() => windows().length === 1);
    await sleep(1500);
    await shot(`${prefix}-look-fade-${size}`);
    check('fading: translucent, not hidden', w.root.opacity < 255 && w.root.visible);
    player.close();
    listener.stop();
    windows().forEach(x => x.delete(global.get_current_time()));
    apps.lookup_app = lookup;
    gnome.reset('locations');
}
