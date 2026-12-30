// SPDX-License-Identifier: GPL-2.0-or-later
// Controls for the media player that is running, over the MPRIS interface players offer on the session bus. GNOME 46
// shows none on the lock screen. Titles come from any app, so they are only ever shown as plain, shortened text.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

const PREFIX = 'org.mpris.MediaPlayer2';
const BUS = 'org.freedesktop.DBus';
const MAX_TEXT = 200;
const MAX_PLAYERS = 16; // any program can take as many names as it likes, and each costs time and memory

Gio._promisify(Gio.DBusProxy, 'new', 'new_finish');
Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');

const LOOPS = ['None', 'Playlist', 'Track'];
const number = value => Number.isFinite(value) && value > 0 ? value : 0;

const plain = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '';

export class Media {
    // changed() is called when there is something else to show
    constructor(guard, changed) {
        this._guard = guard;
        this._changed = changed;
        this._players = new Map(); // bus name -> proxy; the one that changed last is at the end
        this._pending = 0;
        this._add = guard.wrap(this._add.bind(this)); // nobody waits for what it promises
        const bus = Gio.DBus.session;
        const watch = bus.signal_subscribe(BUS, BUS, 'NameOwnerChanged', '/org/freedesktop/DBus', PREFIX,
            Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE, guard.wrap((_bus, _sender, _path, _iface, _signal, args) => {
                const [name, , owner] = args.deepUnpack();
                this._drop(name);
                if (owner)
                    this._add(name);
                changed();
            }));
        guard.undo(() => bus.signal_unsubscribe(watch));
        guard.undo(() => [...this._players.keys()].forEach(name => this._drop(name)));
        guard.wrap(async () => {
            const names = await bus.call(BUS, '/org/freedesktop/DBus', BUS, 'ListNames', null, null,
                Gio.DBusCallFlags.NONE, -1, guard.cancellable);
            names.deepUnpack()[0].filter(name => name.startsWith(`${PREFIX}.`)).forEach(name => this._add(name));
        })();
    }

    // {playing, title, artist, previous, next, art, length (s), shuffle, loop, volume} of the player to control, or
    // null. shuffle, loop and volume are null where the player has none.
    get now() {
        const all = [...this._players.values()].reverse();
        const player = all.find(p => this._get(p, 'PlaybackStatus') === 'Playing') ??
            all.find(p => this._get(p, 'PlaybackStatus') === 'Paused');
        this._player = player;
        if (!player || this._get(player, 'CanControl') === false)
            return null;
        const data = this._get(player, 'Metadata') ?? {};
        const artists = data['xesam:artist']?.deepUnpack?.();
        return {
            playing: this._get(player, 'PlaybackStatus') === 'Playing',
            title: plain(data['xesam:title']?.deepUnpack?.()),
            artist: Array.isArray(artists) ? plain(artists.filter(a => typeof a === 'string').join(', ')) : '',
            previous: this._get(player, 'CanGoPrevious') === true,
            next: this._get(player, 'CanGoNext') === true,
            art: this._art(data['mpris:artUrl']?.deepUnpack?.()),
            length: number(Number(data['mpris:length']?.deepUnpack?.())) / 1e6,
            shuffle: typeof this._get(player, 'Shuffle') === 'boolean' ? this._get(player, 'Shuffle') : null,
            loop: LOOPS.includes(this._get(player, 'LoopStatus')) ? this._get(player, 'LoopStatus') : null,
            volume: typeof this._get(player, 'Volume') === 'number' ? Math.min(1, number(this._get(player, 'Volume'))) : null,
        };
    }

    _art(url) {
        return typeof url === 'string' && url.length < 4096 ? url : '';
    }

    // Seconds into the track, or null. Players do not announce it, it has to be asked for.
    async position() {
        const name = this._player?.g_name;
        if (!name)
            return null;
        try {
            const reply = await Gio.DBus.session.call(name, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties', 'Get',
                new GLib.Variant('(ss)', [`${PREFIX}.Player`, 'Position']), null, Gio.DBusCallFlags.NO_AUTO_START, 1000,
                this._guard.cancellable);
            return number(Number(reply.recursiveUnpack()[0])) / 1e6;
        } catch {
            return null; // many players have none
        }
    }

    toggleShuffle() {
        this._set('Shuffle', new GLib.Variant('b', !this._get(this._player, 'Shuffle')));
    }

    cycleLoop() {
        const loop = LOOPS[(LOOPS.indexOf(this._get(this._player, 'LoopStatus')) + 1) % LOOPS.length];
        this._set('LoopStatus', new GLib.Variant('s', loop));
    }

    set volume(value) {
        this._set('Volume', new GLib.Variant('d', Math.min(1, Math.max(0, value))));
    }

    _set(property, value) {
        this._player && Gio.DBus.session.call(this._player.g_name, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties',
            'Set', new GLib.Variant('(ssv)', [`${PREFIX}.Player`, property, value]), null, Gio.DBusCallFlags.NO_AUTO_START, -1,
            null, null);
    }

    // method: Previous, PlayPause or Next
    press(method) {
        this._player?.call(method, null, Gio.DBusCallFlags.NO_AUTO_START, -1, null, null); // what comes back does not matter
    }

    _get(player, name) {
        return player?.get_cached_property(name)?.deepUnpack();
    }

    async _add(name) {
        if (this._players.size + this._pending >= MAX_PLAYERS)
            return;
        let player;
        this._pending++;
        try {
            player = await Gio.DBusProxy.new(Gio.DBus.session, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name,
                '/org/mpris/MediaPlayer2', `${PREFIX}.Player`, this._guard.cancellable);
        } catch {
            return; // gone again, or locked screen gone
        } finally {
            this._pending--;
        }
        if (this._guard.closed || !player.g_name_owner)
            return;
        this._drop(name);
        this._players.set(name, player);
        player.connectObject('g-properties-changed', this._guard.wrap(() => {
            this._players.delete(name);
            this._players.set(name, player);
            this._changed();
        }), this);
        this._changed();
    }

    _drop(name) {
        this._players.get(name)?.disconnectObject(this);
        this._players.delete(name);
    }
}

// What is seen of it. The buttons cannot take the keyboard focus: keys belong to GNOME's prompt, and the media keys of
// the keyboard work on the lock screen anyway.
export class Card {
    // expand: called when the cover is pressed
    constructor(guard, media, tokens, titles, expand) {
        this._titles = titles;
        this.actor = new St.BoxLayout({
            // under optical glass (glass.js) nothing is painted over it
            vertical: true, visible: false, style: `background-color: ${tokens.optical ? 'transparent' : tokens.surface};` +
                `border: 1px solid ${tokens.optical ? 'transparent' : tokens.hairline}; border-radius: 18px; padding: 12px; spacing: 8px;`,
        });
        const head = new St.BoxLayout({style: 'spacing: 12px;'});
        this.actor.add_child(head);
        this._cover = new St.Button({
            accessible_name: 'Show the cover large', can_focus: false,
            child: new St.Icon({icon_name: 'audio-x-generic-symbolic', icon_size: 56, style: `color: ${tokens.textSoft};`}),
        });
        this._cover.connect('clicked', guard.wrap(expand));
        head.add_child(this._cover);
        const names = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        head.add_child(names);
        const line = style => {
            const text = new St.Label({style, x_align: Clutter.ActorAlign.START});
            text.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            names.add_child(text);
            return text;
        };
        this._title = line(`font-weight: 700; font-size: 1.15em; color: ${tokens.text};`);
        this._artist = line(`color: ${tokens.textSoft};`);
        const row = new St.BoxLayout({style: 'spacing: 12px;', x_align: Clutter.ActorAlign.CENTER});
        this.actor.add_child(row);
        [this._previous, this._play, this._next] = [
            ['Previous', 'Previous', 'media-skip-backward-symbolic'],
            ['PlayPause', 'Play', 'media-playback-start-symbolic'],
            ['Next', 'Next', 'media-skip-forward-symbolic'],
        ].map(([method, name, icon]) => {
            const button = new St.Button({style_class: 'icon-button', icon_name: icon, accessible_name: name, can_focus: false});
            button.connect('clicked', guard.wrap(() => media.press(method)));
            row.add_child(button);
            return button;
        });
    }

    // the cover once it is loaded, or null
    set art(art) {
        if (art === this._shown)
            return;
        this._shown = art;
        this._cover.child = art
            ? new Clutter.Actor({content: art.content, width: this._side * art.width / Math.max(art.width, art.height),
                height: this._side * art.height / Math.max(art.width, art.height)})
            : new St.Icon({icon_name: 'audio-x-generic-symbolic', icon_size: 56});
    }

    show(now, screen) {
        this._side = Math.round(screen.height * 0.07);
        this.actor.visible = !!now;
        if (!now)
            return;
        this._title.text = this._titles ? now.title : '';
        this._artist.text = this._titles ? now.artist : '';
        for (const text of [this._title, this._artist])
            text.visible = !!text.text;
        this._previous.reactive = now.previous;
        this._next.reactive = now.next;
        this._previous.opacity = now.previous ? 255 : 100;
        this._next.opacity = now.next ? 255 : 100;
        this._play.icon_name = `media-playback-${now.playing ? 'pause' : 'start'}-symbolic`;
        this._play.accessible_name = now.playing ? 'Pause' : 'Play';
        this.actor.width = -1;
        this.actor.width = Math.min(Math.max(this.actor.width, screen.height * 0.38), screen.height * 0.5, screen.width * 0.9);
    }
}
