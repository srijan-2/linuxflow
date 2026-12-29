// Control: media players in quick settings (I4), with a fake MPRIS player on the private session bus.
// run: GLASS=0
// run: GLASS=1
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, pointer, shot, sleep, until} from '../harness/lib.js';
import {part, prefix, start} from './control.js';

const ROOT = `<node><interface name="org.mpris.MediaPlayer2">
<property name="Identity" type="s" access="read"/><property name="DesktopEntry" type="s" access="read"/>
<property name="CanRaise" type="b" access="read"/><method name="Raise"/></interface></node>`;
const PLAYER = `<node><interface name="org.mpris.MediaPlayer2.Player">
<property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/>
<property name="CanPlay" type="b" access="read"/><property name="CanGoNext" type="b" access="read"/>
<property name="CanGoPrevious" type="b" access="read"/>
<method name="Play"/><method name="Pause"/><method name="PlayPause"/><method name="Next"/><method name="Previous"/>
</interface></node>`;

class Fake {
    constructor(name, identity) {
        this.calls = [];
        this.status = 'Paused';
        this.meta = {};
        this.canPrevious = true;
        const call = what => () => this.calls.push(what);
        this._root = Gio.DBusExportedObject.wrapJSObject(ROOT, {Identity: identity, DesktopEntry: '', CanRaise: false, Raise: call('Raise')});
        const self = this;
        this._player = Gio.DBusExportedObject.wrapJSObject(PLAYER, {
            get PlaybackStatus() { return self.status; },
            get Metadata() { return new GLib.Variant('a{sv}', self.meta); },
            CanPlay: true, CanGoNext: true,
            get CanGoPrevious() { return self.canPrevious; },
            Play: call('Play'), Pause: call('Pause'), PlayPause: call('PlayPause'), Next: call('Next'), Previous: call('Previous'),
        });
        // one connection each: MPRIS objects all live at the same path
        this._bus = Gio.DBusConnection.new_for_address_sync(Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, null),
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
        this._root.export(this._bus, '/org/mpris/MediaPlayer2');
        this._player.export(this._bus, '/org/mpris/MediaPlayer2');
        this._own = Gio.bus_own_name_on_connection(this._bus, `org.mpris.MediaPlayer2.${name}`, Gio.BusNameOwnerFlags.NONE, null, null);
    }

    set({title, artist, art, status}) {
        this.meta = {'xesam:title': GLib.Variant.new_string(title), 'xesam:artist': new GLib.Variant('as', [artist])};
        if (art)
            this.meta['mpris:artUrl'] = GLib.Variant.new_string(art);
        this.status = status ?? this.status;
        this._player.emit_property_changed('Metadata', new GLib.Variant('a{sv}', this.meta));
        this._player.emit_property_changed('PlaybackStatus', GLib.Variant.new_string(this.status));
        this._player.emit_property_changed('CanGoPrevious', GLib.Variant.new_boolean(this.canPrevious));
    }

    close() {
        this._bus.close_sync(null);
    }
}

export async function run() {
    Main.overview.hide();
    const ext = await start(['media']);
    const card = () => part(ext, 'media')._card;
    const rows = () => card().get_children();
    check('no players, no card', !card().visible);

    const png = `${GLib.getenv('OUT')}/control-art.png`;
    GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, 64, 64).savev(png, 'png', [], []);
    const one = new Fake('fake1', 'Fake Player');
    one.set({title: 'Plain song', artist: 'An Artist', art: `file://${png}`});
    check('a player appears', await until(() => card().visible && rows().length === 1, 5000), rows().length);
    const row = () => rows()[0];
    const text = () => ext && [...row().get_children()[0].child.get_children()[1].get_children()].map(l => l.text);
    check('title and artist are shown', text()[1] === 'Plain song' && text()[2] === 'An Artist' && text()[0] === 'Fake Player', text());
    check('a picture on disk is the artwork', row().get_children()[0].child.get_first_child().gicon instanceof Gio.FileIcon);

    // text from outside: long, with markup, with newlines; and a picture from the network
    one.set({title: '<b>Bold</b> & <i>long</i> ' + 'very long title '.repeat(40) + '\nsecond line', artist: '<span foreground="red">Artist</span>', art: 'https://example.org/a.png', status: 'Playing'});
    check('long text with markup arrives as plain text', await until(() => text()[1].startsWith('<b>Bold</b> & <i>long</i>'), 3000), text()[1]);
    check('no network artwork', row().get_children()[0].child.get_first_child().gicon === null);
    check('playing shows pause', await until(() => row().get_children()[2].accessible_name === 'Pause', 2000));
    Main.panel.statusArea.quickSettings.menu.open();
    await sleep(700);
    const [, w] = [0, card().width];
    check('long text does not make the card wider than the panel', w < 600 && text()[1].length <= 200, w);
    await shot(`${prefix}-media-long`);

    // controls
    const [prev, play, next] = row().get_children().slice(1);
    await pointer.move(...pointer.center(play)); // the first press of a new virtual mouse does not arrive
    await pointer.click(...pointer.center(play));
    check('play/pause reaches the player', await until(() => one.calls.includes('PlayPause'), 2000), one.calls);
    await pointer.click(...pointer.center(next));
    check('next reaches the player', await until(() => one.calls.includes('Next'), 2000), one.calls);
    play.emit('clicked', 1);
    prev.emit('clicked', 1);
    await sleep(200);
    check('keyboard-reachable buttons have names', [prev, play, next].every(b => b.can_focus && b.accessible_name), '');
    one.canPrevious = false;
    one.set({title: 'Plain song', artist: 'An Artist'});
    check('previous is disabled when the player cannot', await until(() => !prev.reactive, 2000));

    // several players
    const two = new Fake('fake2', 'Second Player');
    two.set({title: 'Another one', artist: 'Someone', status: 'Playing'});
    check('two players, two rows', await until(() => rows().filter(r => r.visible).length === 2, 5000), rows().length);
    await sleep(500);
    one.set({title: 'Plain song', artist: 'An Artist', art: `file://${png}`, status: 'Paused'});
    await sleep(500);
    await shot(`${prefix}-media-two`);
    two.close();
    check('a player that leaves takes its row', await until(() => rows().length === 1, 5000), rows().length);
    one.close();
    check('and the card goes with the last', await until(() => !card().visible, 5000));

    // switched off with a player present
    const three = new Fake('fake3', 'Third');
    three.set({title: 'x', artist: 'y'});
    await until(() => card().visible, 5000);
    const items = Main.panel.statusArea.quickSettings.menu._grid.get_n_children();
    ext._modules.get('control')._settings.set_boolean('media', false);
    await sleep(300);
    check('off removes the card', Main.panel.statusArea.quickSettings.menu._grid.get_n_children() === items - 1);
    three.close();
    Main.panel.statusArea.quickSettings.menu.close();
}
