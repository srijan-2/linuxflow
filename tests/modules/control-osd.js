// Control: on-screen displays (I5), with and without the Glass module.
// run: GLASS=0
// run: GLASS=1 SIZE=1920x1080,1280x720
import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, film, press, shot, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';
import {part, prefix, start} from './control.js';
import Clutter from 'gi://Clutter';

const icon = name => new Gio.ThemedIcon({name});
const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'});

export async function run() {
    Main.overview.hide();
    const ext = await start(['osd']);
    const pills = () => part(ext, 'osd')._pills;
    const volume = (level, max = 1, label = null, monitor = -1) =>
        Main.osdWindowManager.show(monitor, icon('audio-volume-medium-symbolic'), label, level, max);
    check('one pill per monitor', pills().length === Main.layoutManager.monitors.length, pills().length);
    check('GNOME\'s show is ours while on', Object.hasOwn(Main.osdWindowManager, 'show'));

    // a volume key: appears where it belongs
    const focus = global.stage.key_focus;
    volume(0.3);
    await sleep(100);
    await until(() => pills().every(p => p.visible && ![p, p._box].some(a => a.get_transition('translation-y') || a.get_transition('opacity'))), 3000);
    for (const [i, pill] of pills().entries()) {
        const m = Main.layoutManager.monitors[i];
        const [x, y] = pill._box.get_transformed_position();
        const [w, h] = pill._box.get_transformed_size();
        check(`monitor ${i}: visible, centred and above the bottom edge`,
            pill.visible && pill.opacity === 255 && Math.abs(x + w / 2 - (m.x + m.width / 2)) < 2 && y + h < m.y + m.height && y > m.y + m.height / 2,
            `${pill.visible} ${pill.opacity} ${x} ${y} ${w} ${h}`);
        check(`monitor ${i}: not reactive, so it takes no clicks`, !pill.reactive && !pill._box.reactive);
    }
    check('focus is where it was', global.stage.key_focus === focus);
    await shot(`${prefix}-osd-30`);

    // keys repeating: same pill, level follows
    const count = Main.uiGroup.get_n_children();
    await film(`${prefix}-osd-level`, async () => {
        for (let i = 4; i <= 14; i++) {
            volume(i / 20);
            await sleep(40);
        }
    }, {slow: 10, ms: 700});
    check('no new actors while a key repeats', Main.uiGroup.get_n_children() === count);
    await until(() => Math.abs(pills()[0]._fill.scale_x - 0.7) < 0.01, 1500);
    check('the bar ends at the last level', Math.abs(pills()[0]._fill.scale_x - 0.7) < 0.01, pills()[0]._fill.scale_x);
    // interrupted: a new level takes over from where the bar is
    St.Settings.get().slow_down_factor = 60;
    volume(0.1);
    await sleep(250);
    const mid = pills()[0]._fill.scale_x;
    volume(0.9);
    await sleep(30);
    St.Settings.get().slow_down_factor = 1;
    check('a new level takes over from where the bar is', pills()[0]._fill.scale_x >= mid && pills()[0]._fill.scale_x < 0.9, `${mid} ${pills()[0]._fill.scale_x}`);

    // GNOME's other uses: a label, a maximum above 100 %, nothing but a label
    volume(1.2, 1.5, 'Headphones – Bluetooth');
    await sleep(500);
    check('device name and over-amplified level', pills()[0]._label.text === 'Headphones – Bluetooth' && pills()[0]._mark.visible &&
        Math.abs(pills()[0]._fill.scale_x - 0.8) < 0.01, `${pills()[0]._label.text} ${pills()[0]._fill.scale_x}`);
    await shot(`${prefix}-osd-over`);
    Main.osdWindowManager.show(-1, icon('audio-card-symbolic'), 'Only <b>text</b> & "quotes"', null, null);
    await sleep(300);
    check('a label alone has no bar and is not markup', !pills()[0]._track.visible && pills()[0]._label.text === 'Only <b>text</b> & "quotes"');
    Main.osdWindowManager.show(-1, icon('audio-card-symbolic'), 'x'.repeat(500), NaN, 'junk');
    await sleep(100);
    check('a long label and nonsense levels are handled', pills()[0]._label.text.length <= 200 && !pills()[0]._track.visible);
    await shot(`${prefix}-osd-label`);

    // one monitor only cancels the others
    if (pills().length > 1) {
        volume(0.5, 1, null, 1);
        check('a request for one monitor shows there and hides the rest',
            await until(() => pills()[1].visible && pills()[1].opacity === 255 && !pills()[0].visible, 1000), pills().map(p => p.opacity).join());
    }

    // goes away by itself, or on hideAll
    volume(0.5);
    check('hides itself', await until(() => pills().every(p => !p.visible), 3500));
    volume(0.5);
    await sleep(200);
    Main.osdWindowManager.hideAll();
    check('hideAll hides', await until(() => pills().every(p => !p.visible), 800));

    // the look in the other appearances
    for (const scheme of ['light', 'dark']) {
        desktop.set_string('color-scheme', `prefer-${scheme}`);
        await sleep(500);
        volume(0.6, 1, 'Volume');
        await sleep(500);
        await shot(`${prefix}-osd-${scheme}`);
    }
    a11y.set_boolean('high-contrast', true);
    await sleep(500);
    volume(0.6);
    await sleep(500);
    await shot(`${prefix}-osd-contrast`);
    a11y.set_boolean('high-contrast', false);
    desktop.set_double('text-scaling-factor', 1.5);
    await sleep(500);
    volume(1.2, 1.5, 'Headphones – Bluetooth');
    await sleep(500);
    const m = Main.layoutManager.monitors[0];
    const [, h] = pills()[0]._box.get_transformed_size();
    const [, y] = pills()[0]._box.get_transformed_position();
    check('large text still fits above the bottom edge', y + h <= m.y + m.height && h > 50, `${y} ${h}`);
    await shot(`${prefix}-osd-large`);
    desktop.set_double('text-scaling-factor', 1);

    // animations off: the level jumps
    desktop.set_boolean('enable-animations', false);
    volume(0.2);
    await sleep(200);
    volume(0.8);
    check('without animations the bar is at its place at once', Math.abs(pills()[0]._fill.scale_x - 0.8) < 0.001, pills()[0]._fill.scale_x);
    desktop.set_boolean('enable-animations', true);

    // monitors come and go
    Main.layoutManager.emit('monitors-changed');
    check('still one per monitor after a change', pills().length === Main.layoutManager.monitors.length);

    // off in the middle of it all
    volume(0.5);
    await sleep(30);
    const settings = ext._settings;
    settings.set_boolean('module-control', false);
    await sleep(300);
    check('off: GNOME\'s own show is back', !Object.hasOwn(Main.osdWindowManager, 'show') && !Object.hasOwn(Main.osdWindowManager, 'hideAll'));
    Main.osdWindowManager.show(-1, icon('audio-volume-low-symbolic'), null, 0.1, 1);
    await sleep(200);
    check('and works', Main.osdWindowManager._osdWindows.every(w => w.visible), Main.osdWindowManager._osdWindows.map(w => w.visible).join());
    Main.osdWindowManager.hideAll();
}
