// The module manager and shared theme: isolation, crash guard, clean stop, appearance changes.
// expect: dock could not start|test failure, expected|safe mode|stopped while starting
import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, mockCalls, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';

export async function run() {
    const ext = await spaces();
    const {Modules} = await import(Main.extensionManager.lookup(SPACES).dir.get_child('modules.js').get_uri());
    const settings = ext._settings;
    const events = [];
    class Good {
        enable() { events.push('good on'); }
        disable() { events.push('good off'); }
    }
    class Bad {
        static giveBack() { events.push('bad gave back'); }
        enable() { this.half = true; throw new Error('test failure, expected'); }
        disable() { events.push(`bad cleaned up ${this.half}`); }
    }
    const make = () => new Modules(settings, {dock: Bad, widgets: Good}, {});

    settings.set_boolean('module-dock', true);
    settings.set_boolean('module-widgets', true);
    let modules = make();
    modules.start();
    check('a failing module is cleaned up and the next still starts',
        events.join() === 'bad cleaned up true,bad gave back,good on', events.join());
    check('the failure is reported', modules.errors.get('dock') === 'test failure, expected');
    check('modules are marked as starting', settings.get_strv('starting').join() === 'dock,widgets');
    settings.set_boolean('module-widgets', false);
    await sleep(100);
    check('a switch works while running', events.at(-1) === 'good off' && !modules.get('widgets'));
    modules.destroy();
    check('a clean stop clears the mark', settings.get_strv('starting').length === 0);

    settings.set_boolean('module-widgets', true);
    settings.set_strv('starting', ['dock', 'widgets', 'no-such-module']); // as a crash would leave it
    events.length = 0;
    modules = make();
    modules.start();
    check('after a crash the suspects are off', !settings.get_boolean('module-widgets') && events.join() === 'bad gave back', events.join());
    modules.destroy();
    settings.set_boolean('module-dock', false);

    const box = new St.Widget({style_class: 'sp-surface', width: 10, height: 10});
    Main.uiGroup.add_child(box);
    const colour = () => box.get_theme_node().get_background_color().to_string();
    const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    iface.set_string('color-scheme', 'prefer-dark');
    await sleep(500);
    const dark = colour();
    iface.set_string('color-scheme', 'prefer-light');
    await sleep(500);
    check('the look follows light and dark', dark.startsWith('#16191e') && colour().startsWith('#f7f8fa'), `${dark} ${colour()}`);
    settings.set_double('surface-opacity', 1);
    check('opacity applies at once', await until(() => colour() === '#f7f8faff', 1000), colour());
    const sheets = () => St.ThemeContext.get_for_stage(global.stage).get_theme().get_custom_stylesheets()
        .filter(f => f.get_path().includes('spaces-theme')).length;
    check('one generated stylesheet loaded', sheets() === 1, sheets());
    await toggle(SPACES, false);
    check('none after disable', sheets() === 0, sheets());
    box.destroy();
    check('the mocked login service is used, not the real one', Array.isArray(mockCalls()));
}
