// SPDX-License-Identifier: GPL-2.0-or-later
// Media (I4): a card in quick settings with one row per running MPRIS player. GNOME's own MprisPlayer does the talking
// to the players; only the card is ours. Everything a player sends is plain text, never markup; pictures are taken
// from disk or by https (logic.js).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {MprisPlayer} from 'resource:///org/gnome/shell/ui/mpris.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {artFile} from './logic.js';
import {install, uninstall} from './quick.js';

const PREFIX = 'org.mpris.MediaPlayer2.';
const plain = (text, max = 200) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function button(icon, name, onClick) {
    const b = new St.Button({
        style_class: 'sp-button sp-control-button', can_focus: true, accessible_name: name,
        child: new St.Icon({icon_name: icon, style_class: 'sp-text sp-control-button-icon'}),
    });
    b.connect('clicked', onClick);
    return b;
}

// One player: art, names and the three buttons. Also used by the Widgets module.
export class Row {
    constructor(player) {
        this.player = player;
        this.actor = new St.BoxLayout({style_class: 'sp-control-media-row', x_expand: true, visible: false});
        this._art = new St.Icon({style_class: 'sp-control-art', fallback_icon_name: 'audio-x-generic-symbolic'});
        this._app = new St.Label({style_class: 'sp-small'});
        this._title = new St.Label({style_class: 'sp-title sp-control-title'});
        this._artist = new St.Label({style_class: 'sp-soft'});
        const text = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        [this._app, this._title, this._artist].forEach(l => text.add_child(l));
        const open = new St.Button({
            style_class: 'sp-row sp-control-open', can_focus: true, x_expand: true, x_align: Clutter.ActorAlign.FILL,
            child: new St.BoxLayout({x_expand: true}),
        });
        open.child.add_child(this._art);
        open.child.add_child(text);
        open.connect('clicked', () => {
            Main.panel.closeQuickSettings();
            player.raise();
        });
        this._prev = button('media-skip-backward-symbolic', 'Previous', () => player.previous());
        this._play = button('media-playback-start-symbolic', 'Play', () => player.playPause());
        this._next = button('media-skip-forward-symbolic', 'Next', () => player.next());
        this.actor.add_child(open);
        [this._prev, this._play, this._next].forEach(b => {
            b.y_align = Clutter.ActorAlign.CENTER;
            this.actor.add_child(b);
        });
        player.connectObject('changed', () => this.update(), this);
        this.update();
    }

    // Buttons on a line of their own: the Widgets module has more height than width for one player.
    stack(on) {
        if (on === this.actor.vertical)
            return;
        this.actor.vertical = on;
        const line = on ? new St.BoxLayout({style_class: 'sp-control-media-row', x_align: Clutter.ActorAlign.CENTER}) : this.actor;
        const old = this._prev.get_parent();
        if (on)
            this.actor.add_child(line);
        for (const b of [this._prev, this._play, this._next]) {
            old.remove_child(b);
            line.add_child(b);
        }
        if (!on)
            old.destroy();
    }

    update() {
        const {player} = this;
        const art = artFile(player.trackCoverUrl);
        this._art.gicon = art ? new Gio.FileIcon({file: Gio.File.new_for_uri(art)}) : null;
        this._app.text = plain(player.source.title, 60);
        this._title.text = plain(player.trackTitle);
        this._artist.text = plain(player.trackArtists.join(', '));
        const playing = player.status === 'Playing';
        this._play.child.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._play.accessible_name = playing ? 'Pause' : 'Play';
        this._prev.reactive = this._prev.can_focus = !!player.canGoPrevious;
        this._next.reactive = this._next.can_focus = !!player.canGoNext;
        this._prev.opacity = this._prev.reactive ? 255 : 110;
        this._next.opacity = this._next.reactive ? 255 : 110;
    }

    destroy() {
        this.player.disconnectObject(this);
        this.actor.destroy();
    }
}

// A Row for every MPRIS player that is running, added to `box`. sync() is called when rows come, go, show or hide.
export class Players {
    constructor(box, sync) {
        this._box = box;
        this._sync = sync;
    }

    enable() {
        this._rows = new Map();
        this._cancel = new Gio.Cancellable();
        this._watch = Gio.DBus.session.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus',
            'NameOwnerChanged', '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
            (_c, _s, _p, _i, _n, args) => {
                const [name, oldOwner, newOwner] = args.deepUnpack();
                if (name.startsWith(PREFIX) && newOwner && !oldOwner)
                    this._add(name);
            });
        Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames',
            null, null, Gio.DBusCallFlags.NONE, -1, this._cancel, (c, res) => {
                try {
                    c.call_finish(res).deepUnpack()[0].filter(n => n.startsWith(PREFIX)).forEach(n => this._add(n));
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.warn(`Spaces: cannot list media players: ${e.message}`);
                }
            });
    }

    disable() {
        this._cancel?.cancel();
        if (this._watch)
            Gio.DBus.session.signal_unsubscribe(this._watch);
        for (const row of this._rows?.values() ?? []) {
            try {
                row.player._close(); // GNOME's player has no other way to let go of its D-Bus proxies
            } catch (e) {
                // already closed
            }
            row.player.disconnectObject(this);
        }
        this._rows?.forEach(row => row.destroy());
        this._rows = this._watch = this._cancel = null;
    }

    get shown() {
        return [...this._rows?.values() ?? []].filter(row => row.actor.visible);
    }

    get any() {
        return this.shown.length > 0;
    }

    _add(name) {
        if (!this._rows || this._rows.has(name))
            return;
        const player = new MprisPlayer(name);
        const row = new Row(player);
        this._rows.set(name, row);
        this._box.add_child(row.actor);
        player.connectObject(
            'show', () => this._show(row, true),
            'hide', () => this._show(row, false),
            'closed', () => {
                this._rows.delete(name);
                row.destroy();
                this._sync();
            }, this);
    }

    _show(row, on) {
        row.actor.visible = on;
        this._sync();
    }
}

export class Media {
    enable() {
        this._card = new St.BoxLayout({
            style_class: 'sp-card sp-control-media', vertical: true, x_expand: true, visible: false,
            accessible_name: 'Media players',
        });
        this._indicator = install([this._card], 2);
        this._players = new Players(this._card, () => this._sync());
        this._players.enable();
    }

    disable() {
        this._players?.disable();
        uninstall(this._indicator);
        this._indicator = this._card = this._players = null;
    }

    _sync() {
        this._card.visible = this._players.any;
    }
}
