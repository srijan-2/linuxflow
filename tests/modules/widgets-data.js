// Widgets with data: battery, media, system, weather, reminders, service status (J1-J4), on mocks only.
// run: GLASS=0
// run: GLASS=1
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, log, mock, mockCalls, pointer, shot, sleep, until} from '../harness/lib.js';
import {cardsModule, mod, prefix, start} from './widgets.js';

const UPOWER = '/org/freedesktop/UPower/devices/DisplayDevice', DEVICE = 'org.freedesktop.UPower.Device';
const entry = (kind, corner, col, row, size = 'small') => ({kind, size, corner, col, row});
export const call = (method, signature, args) => Gio.DBus.system.call_sync('org.spaces.Mock', '/mock', 'org.spaces.Mock', method,
    new GLib.Variant(signature, args), null, 0, -1, null);
export const texts = actor => {
    const out = [];
    (function walk(a) {
        if (!a.visible)
            return;
        if (a instanceof St.Label)
            out.push(a.text);
        a.get_children().forEach(walk);
    })(actor);
    return out;
};

const ROOT = '<node><interface name="org.mpris.MediaPlayer2"><property name="Identity" type="s" access="read"/><property name="DesktopEntry" type="s" access="read"/><property name="CanRaise" type="b" access="read"/><method name="Raise"/></interface></node>';
const PLAYER = `<node><interface name="org.mpris.MediaPlayer2.Player"><property name="PlaybackStatus" type="s" access="read"/>
<property name="Metadata" type="a{sv}" access="read"/><property name="CanPlay" type="b" access="read"/><property name="CanGoNext" type="b" access="read"/>
<property name="CanGoPrevious" type="b" access="read"/><method name="Play"/><method name="Pause"/><method name="PlayPause"/><method name="Next"/><method name="Previous"/></interface></node>`;

export class Fake {
    constructor(name) {
        this.calls = [];
        const call_ = what => () => this.calls.push(what);
        this.meta = {};
        const self = this;
        this._root = Gio.DBusExportedObject.wrapJSObject(ROOT, {Identity: 'Fake Player', DesktopEntry: '', CanRaise: false, Raise: call_('Raise')});
        this._player = Gio.DBusExportedObject.wrapJSObject(PLAYER, {
            PlaybackStatus: 'Playing', get Metadata() { return new GLib.Variant('a{sv}', self.meta); },
            CanPlay: true, CanGoNext: true, CanGoPrevious: true,
            Play: call_('Play'), Pause: call_('Pause'), PlayPause: call_('PlayPause'), Next: call_('Next'), Previous: call_('Previous'),
        });
        this._bus = Gio.DBusConnection.new_for_address_sync(Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, null),
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
        this._root.export(this._bus, '/org/mpris/MediaPlayer2');
        this._player.export(this._bus, '/org/mpris/MediaPlayer2');
        Gio.bus_own_name_on_connection(this._bus, `org.mpris.MediaPlayer2.${name}`, Gio.BusNameOwnerFlags.NONE, null, null);
    }

    set(title, artist, art) {
        this.meta = {'xesam:title': GLib.Variant.new_string(title), 'xesam:artist': new GLib.Variant('as', [artist])};
        if (art)
            this.meta['mpris:artUrl'] = GLib.Variant.new_string(art);
        this._player.emit_property_changed('Metadata', new GLib.Variant('a{sv}', this.meta));
    }

    close() {
        this._bus.close_sync(null);
    }
}

export async function run() {
    Main.overview.hide();
    const ext = await start({layout: [
        entry('battery', 'tl', 0, 0, 'medium'), entry('media', 'tl', 4, 0), entry('system', 'tr', 0, 0, 'medium'),
        entry('reminders', 'tl', 0, 3, 'medium'), entry('services', 'tl', 4, 3, 'medium'), entry('weather', 'bl', 0, 0),
    ]});
    const w = mod(ext);
    const {timers} = await cardsModule(ext);
    const card = kind => w.cards.get(kind);

    // J1 battery: UPower's signals
    check('weather is off by default: not created, not offered', !card('weather') && !w.addable().includes('weather'), [...w.cards.keys()]);
    check('battery: time left and power from UPower', await until(() => texts(card('battery').actor).join('|').includes('72 %') &&
        texts(card('battery').actor).join('|').includes('2 h 30 min left'), 5000), texts(card('battery').actor));
    check('battery: power and health on the medium one', texts(card('battery').actor).join().includes('9.5 W · Health 83 %'), texts(card('battery').actor));
    mock(UPOWER, DEVICE, 'State', GLib.Variant.new_uint32(1));
    mock(UPOWER, DEVICE, 'TimeToFull', new GLib.Variant('x', 3600));
    mock(UPOWER, DEVICE, 'Percentage', GLib.Variant.new_double(80));
    check('battery: follows a signal, no polling', await until(() => texts(card('battery').actor).join().includes('1 h to full') && texts(card('battery').actor).join().includes('80 %'), 3000), texts(card('battery').actor));
    mock(UPOWER, DEVICE, 'IsPresent', GLib.Variant.new_boolean(false));
    check('battery: says so without one', await until(() => texts(card('battery').actor).includes('No battery'), 3000), texts(card('battery').actor));
    mock(UPOWER, DEVICE, 'IsPresent', GLib.Variant.new_boolean(true));

    // J1 media
    check('media: says so with no player', texts(card('media').actor).includes('No player is running'));
    const png = `${GLib.getenv('OUT')}/widgets-art.png`;
    GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 64, 64).savev(png, 'png', [], []);
    const player = new Fake('fakew');
    player.set('A <b>bold</b> & long title '.repeat(12), '<i>Artist</i>', `file://${png}`);
    const rows = () => card('media').actor.get_children().slice(1);
    check('media: a player is shown', await until(() => rows().some(r => r.visible), 5000));
    const shown = texts(card('media').actor);
    check('media: text is plain, and not too long', shown.some(t => t.startsWith('A <b>bold</b> &')) && shown.includes('<i>Artist</i>') && shown.every(t => t.length <= 200), shown);
    check('media: the empty line is gone', !shown.includes('No player is running'));
    check('media: artwork from a file', (function find(a) { return a.gicon instanceof Gio.FileIcon || a.get_children().some(find); })(card('media').actor));
    player.set('Net art', 'x', 'https://example.org/a.png');
    await sleep(400);
    check('media: no artwork from the network', !(function find(a) { return a.gicon instanceof Gio.FileIcon || a.get_children().some(find); })(card('media').actor));
    const [, play, next] = rows().find(r => r.visible).get_children()[1].get_children(); // one player: buttons below
    await shot(`${prefix}-media`);
    await pointer.move(...pointer.center(play)); // the first press of a new virtual mouse does not arrive
    await pointer.click(...pointer.center(play));
    check('media: a real click on play reaches the player', await until(() => player.calls.includes('PlayPause'), 2000), player.calls);
    await pointer.click(...pointer.center(next));
    check('media: and next', await until(() => player.calls.includes('Next'), 2000), player.calls);
    check('media: buttons are real, named and focusable', [play, next].every(b => b.reactive && b.can_focus && b.accessible_name));
    player.close();
    check('media: the player leaves, the line comes back', await until(() => texts(card('media').actor).includes('No player is running'), 5000));

    // J1 system
    const system = card('system');
    check('system: numbers appear', await until(() => /\d+ %/.test(system._cpu._value.text) && /of/.test(system._mem._value.text) && /of/.test(system._disk._value.text), 8000), texts(system.actor));
    let reads = 0;
    const original = system._read.bind(system);
    system._read = c => (reads++, original(c));
    system.stop();
    system.start(); // one read now, then every 2 s
    await sleep(6500);
    check('system: at most every 2 s', reads >= 2 && reads <= 4, reads);
    system._read = original;
    system.setSeen(false);
    check('system: not seen, no timer', !system._timer && !system._cancel);
    system.setSeen(true);

    // J2 weather: off by default; opt in; GNOME's own state decides what it says
    w._settings.set_boolean('weather', true);
    await sleep(500);
    check('weather: allowed, then it is offered and shown', card('weather') && !w.addable().includes('weather'));
    const weather = card('weather');
    const {source} = await import(ext.dir.get_child('modules/widgets/weather.js').get_uri());
    const said = () => texts(weather.actor).join(' ');
    check('weather: GNOME Weather is not installed: one line, nothing asked', said().includes('GNOME Weather is not installed') && !weather._client, said());
    const apps = Shell.AppSystem.get_default();
    const lookup = apps.lookup_app;
    apps.lookup_app = name => (name === 'org.gnome.Weather.desktop' ? {app_info: {has_key: () => false}} : lookup.call(apps, name));
    const gnome = new Gio.Settings({schema_id: 'org.gnome.shell.weather'});
    weather._setup();
    check('weather: installed, no place: says so, nothing asked', said().includes('No place is set') && !weather._client, said());
    gnome.set_boolean('automatic-location', true);
    await sleep(200);
    check('weather: automatic location is never used by us', said().includes('automatic location') && !weather._client, said());
    gnome.set_boolean('automatic-location', false);
    let updates = 0;
    const {EventEmitter} = await import('resource:///org/gnome/shell/misc/signals.js');
    const fake = Object.assign(new EventEmitter(), {available: true, hasLocation: true, loading: false, update: () => updates++, info: {
        is_valid: () => true, get_symbolic_icon_name: () => 'weather-clear-symbolic', get_temp_summary: () => '21 °C',
        get_conditions: () => '-', get_sky: () => 'Clear <b>sky</b>', location: {get_name: () => 'Testville'}}});
    check('weather: the client is the one of GNOME\'s date menu', source.client()?.constructor.name === 'WeatherClient');
    source.client = () => fake;
    gnome.set_value('locations', new GLib.Variant('av', [GLib.Variant.new_string('a place')]));
    await sleep(300);
    weather.setSeen(false);
    weather.setSeen(true);
    check('weather: with a place, through the client: temperature, sky, place, as plain text',
        said().includes('21 °C') && said().includes('Clear <b>sky</b>') && said().includes('Testville') && updates >= 1, said());
    check('weather: asked once, not at every uncovering', updates === 1, updates);
    check('weather: and again later, while it is seen', timers.has(weather._timer));
    weather.setSeen(false);
    check('weather: not seen: no timer', !weather._timer);
    weather.setSeen(true);
    fake.loading = true;
    fake.emit('changed');
    check('weather: loading', said().includes('Loading'), said());
    gnome.reset('locations');
    apps.lookup_app = lookup;
    w._settings.set_boolean('weather', false);
    await sleep(300);
    check('weather: switched off again, it is gone', !card('weather'));

    // J3 reminders
    const reminders = card('reminders');
    const now = Math.floor(Date.now() / 1000);
    const ranged = () => mockCalls().some(c => c.startsWith('calendar SetTimeRange'));
    check('reminders: asks the calendar service for today', await until(ranged, 5000));
    check('reminders: none yet', texts(reminders.actor).some(t => /Nothing more today/.test(t)), texts(reminders.actor));
    // coming events must still be today, however late the test runs
    const left = new Date().setHours(24, 0, 0, 0) / 1000 - now;
    const later = f => now + Math.floor(left * f);
    call('Event', '(ssxx)', ['s\ne1\n', 'Dentist <b>now</b> & more', later(0.3), later(0.5)]);
    call('Event', '(ssxx)', ['s\ne2\n', 'Long '.repeat(80), later(0.6), later(0.7)]);
    call('Event', '(ssxx)', ['s\ne3\n', 'Already over', now - 7200, now - 3600]);
    check('reminders: coming events, plain text, long ones cut', await until(() => texts(reminders.actor).some(t => t.startsWith('Dentist <b>now</b>')), 5000) &&
        texts(reminders.actor).every(t => t.length <= 120) && !texts(reminders.actor).includes('Already over'), texts(reminders.actor));
    check('reminders: no label uses markup', !(function find(a) { return a.clutter_text?.use_markup || a.get_children().some(find); })(reminders.actor));
    await shot(`${prefix}-reminders`);
    call('Event', '(ssxx)', ['s\ne1\n', '', 0, 0]);
    check('reminders: a removed event goes', await until(() => !texts(reminders.actor).some(t => t.startsWith('Dentist')), 5000), texts(reminders.actor));

    // J4 services
    const listener = new Gio.SocketService();
    const address = listener.add_address(Gio.InetSocketAddress.new_from_string('127.0.0.1', 0), Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT, null)[1];
    let connections = 0;
    listener.connect('incoming', () => (connections++, false));
    listener.start();
    const port = address.port;
    w._settings.set_strv('units', ['mock.service', 'broken.service', 'late.service', '../etc/passwd.service', 'bad name.service']);
    w._settings.set_value('ports', new GLib.Variant('au', [port, 0, 70000]));
    await sleep(1000);
    const services = card('services');
    const line = name => texts(services.actor).join('|');
    check('services: only valid entries are shown', !line().includes('passwd') && !line().includes('bad name') && line().includes('mock.service') && line().includes(`127.0.0.1:${port}`) && !line().includes('70000'), line());
    check('services: unit states by D-Bus', await until(() => line().includes('running') && line().includes('failed') && line().includes('not loaded'), 5000), line());
    check('services: it subscribed, and nothing else was asked of systemd', mockCalls().includes('systemd Subscribe') && !mockCalls().some(c => /Start|Stop|Restart|Kill/.test(c)), mockCalls());
    call('Unit', '(sss)', ['late.service', 'active', 'running']);
    check('services: a unit that appears is followed', await until(() => texts(services.actor).filter(t => t === 'running').length === 2, 5000), line());
    call('Unit', '(sss)', ['late.service', 'inactive', 'dead']);
    check('services: a state change arrives by signal', await until(() => texts(services.actor).includes('inactive'), 5000), line());
    call('Unit', '(sss)', ['late.service', '', '']);
    check('services: a removed unit is "not loaded"', await until(() => texts(services.actor).filter(t => t === 'not loaded').length === 1, 5000), line());
    const asked = () => mockCalls().filter(c => c === 'systemd ListUnitsByPatterns').length;
    const before = asked();
    call('Unit', '(sss)', ['late.service', 'touched', '']); // `systemctl --user status`, for example
    await sleep(1500);
    check('services: a unit loaded for a moment is asked about once, and never read', asked() - before === 1 && !mockCalls().includes('systemd unit read'),
        `${asked() - before} ${mockCalls().filter(c => c === 'systemd unit read').length}`);
    check('services: a listening port is open, tried on 127.0.0.1 only', await until(() => texts(services.actor).includes('open'), 5000) && connections >= 1, `${line()} ${connections}`);
    const tried = connections;
    await sleep(3000);
    check('services: not again for 15 s', connections === tried, `${tried} ${connections}`);
    listener.stop();
    listener.close();
    services.stop();
    services.start();
    check('services: a closed port says closed', await until(() => texts(services.actor).includes('closed'), 5000), line());
    check('services: ports are looked at only while it can be seen', services._timer && timers.has(services._timer));
    services.setSeen(false);
    check('services: not seen: no timer, no look', !services._timer && !services._look);
    services.setSeen(true);
    await shot(`${prefix}-data`);

    // the connection is the Shell's: someone else on it may have subscribed already
    const unsubscribed = () => mockCalls().filter(c => c === 'systemd Unsubscribe').length;
    w._settings.set_strv('units', []);
    check('services: our own subscription is given back', await until(() => unsubscribed() === 1, 5000), mockCalls());
    Gio.DBus.session.call_sync('org.freedesktop.systemd1', '/org/freedesktop/systemd1', 'org.freedesktop.systemd1.Manager',
        'Subscribe', null, null, Gio.DBusCallFlags.NONE, -1, null);
    w._settings.set_strv('units', ['mock.service']);
    check('services: already subscribed is fine', await until(() => texts(card('services').actor).includes('running'), 5000),
        texts(card('services').actor));
    w._settings.set_strv('units', []);
    await sleep(1000);
    check('services: a subscription that was not ours stays', unsubscribed() === 1, mockCalls());
    log('done');
}
