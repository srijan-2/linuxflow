// SPDX-License-Identifier: GPL-2.0-or-later
// Weather (J2): only through GNOME's own client (misc/weather.js, GWeather) and the place chosen in GNOME Weather. It
// uses the network, so it is off until the user turns it on. The client is the one of GNOME's date menu: it is there anyway,
// and one of our own could not be closed again. Spaces never works out where the user is: with GNOME Weather's
// "automatic location" nothing is asked, and the card says so.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {after, Card, cancel} from './card.js';
import {plain} from './logic.js';

// Tests put a stand-in here, so no test ever reaches the network
export const source = {client: () => Main.panel.statusArea.dateMenu?._weatherItem?._weatherClient};

const OLD = 30 * 60000, BROKEN = 60000; // ms after which a forecast, or none, is asked for again
let asked = 0; // when that was

export class Weather extends Card {
    constructor(size) {
        super('weather', size);
        this._icon = new St.Icon({icon_name: 'weather-clear-symbolic', style_class: 'sp-text sp-widget-icon'});
        this._temp = new St.Label({style_class: 'sp-title'});
        this._text = new St.Label({style_class: 'sp-soft'});
        this._place = new St.Label({style_class: 'sp-small'});
        const head = new St.BoxLayout({style_class: 'sp-widget-row'});
        head.add_child(this._icon);
        head.add_child(this._temp);
        this.actor.add_child(head);
        [this._text, this._place].forEach(l => this.actor.add_child(l));
        this._text.clutter_text.line_wrap = true;
        this._text.x_align = this._place.x_align = Clutter.ActorAlign.START;
        this._gnome = new Gio.Settings({schema_id: 'org.gnome.shell.weather'});
        this._gnome.connectObject('changed::locations', () => this._setup(), 'changed::automatic-location', () => this._setup(), this);
        Shell.AppSystem.get_default().connectObject('installed-changed', () => this._setup(), this);
        this._setup();
    }

    // Whether there is anything to ask GNOME's client at all
    _setup() {
        this._client?.disconnectObject(this);
        this._client = null;
        if (this._gnome.get_boolean('automatic-location')) {
            this._say('Weather is not shown: GNOME Weather uses your automatic location. Choose a place there.');
        } else if (!Shell.AppSystem.get_default().lookup_app('org.gnome.Weather.desktop')) {
            this._say('GNOME Weather is not installed. Install it and choose a place there.');
        } else if (!this._gnome.get_value('locations').deepUnpack().length) {
            this._say('No place is set. Choose one in GNOME Weather.');
        } else {
            this._client = source.client();
            if (!this._client) {
                this._say('Weather information is unavailable');
                return;
            }
            this._client.connectObject('changed', () => this._sync(), this);
            this._sync();
            if (this.seen)
                this._refresh();
        }
    }

    _say(text) {
        this._temp.text = '';
        this._icon.visible = false;
        this._place.text = '';
        this._text.text = text;
    }

    start() {
        this._refresh();
        this._sync();
    }

    stop() {
        cancel(this._timer);
        this._timer = null;
    }

    _refresh() {
        this.stop();
        if (!this._client)
            return;
        const wait = () => asked + (this._client.info.is_valid() ? OLD : BROKEN) - Date.now();
        if (wait() <= 0) {
            asked = Date.now();
            this._client.update();
        }
        this._timer = after(Math.min(Math.max(wait(), BROKEN), OLD), () => this._refresh());
    }

    _sync() {
        const client = this._client;
        if (!client)
            return;
        if (!client.hasLocation) {
            this._say('No place is set. Choose one in GNOME Weather.');
            return;
        }
        const {info} = client;
        this._icon.visible = true;
        if (client.loading || !info.is_valid()) {
            this._say(client.loading ? 'Loading…' : 'Weather information is unavailable');
            return;
        }
        this._icon.icon_name = info.get_symbolic_icon_name();
        this._temp.text = plain(info.get_temp_summary(), 30);
        this._text.text = plain(info.get_conditions() !== '-' ? info.get_conditions() : info.get_sky(), 60);
        this._place.text = plain(info.location?.get_name(), 40);
        this.actor.accessible_name = `Weather, ${this._temp.text}, ${this._text.text}, ${this._place.text}`;
    }

    destroy() {
        this._client?.disconnectObject(this);
        this._gnome.disconnectObject(this);
        Shell.AppSystem.get_default().disconnectObject(this);
        this._client = null;
        super.destroy();
    }
}
