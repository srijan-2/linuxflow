// SPDX-License-Identifier: GPL-2.0-or-later
// How the lock screen looks, measured: the prompt is GNOME's pixel for pixel, the picture is the desktop's pixel for
// pixel, the text can be read on every wallpaper. Leaves a picture of each in tests/out.
// With real depth if tests/out/lock-assets.txt is there: one line per picture, its path and then what cut.py printed for it.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {check, film, log, OUT, press, shot, sleep, spaces, until} from './harness/lib.js';
import {CACHE, clockShown, desktop, dialog, difference, draw, enable, FOLDER, layer, LOCK, lock, lockSettings, lookup, pixels, player, scene,
    tell, texts, unlock, wallpaper} from './lock-lib.js';

const face = () => lookup().stateObj._face;
const [WIDTH, HEIGHT] = GLib.getenv('SIZE').split(',')[0].split('x').map(Number);
const tag = `${HEIGHT}`;
const ready = async () => {
    await until(clockShown, 5000);
    await sleep(700);
};

// the contrast of the digits, date and hint against the picture behind them: [least, 5 % of the pixels have less]
async function measure(contrast, digits) {
    const [rows, content] = [face()._rows, face()._content];
    const boxOf = actor => {
        const [x, y] = actor.get_transformed_position();
        return {x, y, width: actor.width, height: actor.height};
    };
    const large = rows.flatMap(row => {
        const {x, y} = boxOf(row);
        return digits(row).map(cell => ({...cell, x: cell.x + x, y: cell.y + y}));
    });
    const words = [];
    (function find(actor) {
        if (actor instanceof Clutter.Text && !rows.includes(actor))
            words.push(actor);
        actor.get_children().forEach(find);
    })(content);
    const lines = words.filter(w => w.get_parent().opacity === 255).map(boxOf);
    [...rows, ...words].forEach(actor => (actor.opacity = 0));
    const picture = await pixels('lock-measure');
    [...rows, ...words].forEach(actor => (actor.opacity = 255));
    return [large, lines].map(boxes => {
        const all = boxes.flatMap(box => {
            const found = [];
            for (let y = Math.ceil(box.y); y < box.y + box.height; y += 2) {
                for (let x = Math.ceil(box.x); x < box.x + box.width; x += 2)
                    found.push(contrast(face()._ink, [...picture.at(x, y)]));
            }
            return found;
        }).sort((a, b) => a - b);
        return [all[0], all[Math.floor(all.length * 0.05)]];
    });
}

export async function run() {
    await spaces();
    Main.overview.hide();
    desktop.set_string('font-name', 'Ubuntu 11');
    desktop.set_boolean('cursor-blink', false);
    const picture = scene([WIDTH, HEIGHT]);
    wallpaper(picture);
    tell(picture, FOLDER);
    await sleep(1000);

    // --- the prompt, without ours and with it ---
    const prompt = async name => {
        await lock();
        await sleep(1500);
        await press(Clutter.KEY_a);
        await until(() => dialog()._adjustment.value === 1);
        await sleep(1500);
        const got = await pixels(`${name}-${tag}`);
        const box = dialog()._promptBox.get_transformed_extents();
        await unlock();
        return [got, {x: Math.floor(box.origin.x), y: Math.floor(box.origin.y), width: Math.ceil(box.size.width), height: Math.ceil(box.size.height)}];
    };
    // GNOME alone draws the password field in one of two heights, by chance: both are taken, and ours is compared to
    // the one of the same height.
    const both = async name => {
        const found = new Map();
        for (let i = 0; i < 20 && found.size < 2; i++) {
            const [got, box] = await prompt(`${name}-${found.size}`);
            found.set(JSON.stringify(box), [got, box]);
        }
        return found;
    };
    await until(() => lookup());
    Main.extensionManager.disableExtension(LOCK);
    const without = await both('lock-prompt-without');
    await enable();
    const withOurs = await both('lock-prompt-with');
    const {digits} = await import(lookup().dir.get_child('clock.js').get_uri());
    const {contrast} = await import(lookup().dir.get_child('ui/tokens.js').get_uri());
    check('the prompt is where GNOME puts it', withOurs.size === 2 && [...withOurs.keys()].every(place => without.has(place)),
        `${[...without.keys()]} ${[...withOurs.keys()]}`);
    for (const [place, [got, area]] of withOurs) {
        const [stock] = without.get(place) ?? [];
        if (!stock)
            continue;
        const [inside, everything] = [difference(stock, got, area), difference(stock, got)];
        check(`${area.height} high: it is GNOME’s pixel for pixel, and so is everything around it`,
            inside.max === 0 && everything.max === 0, JSON.stringify([inside, everything]));
        log(`prompt ${place}: largest difference ${inside.max}, whole screen ${everything.max}`);
    }

    // --- the picture ---
    const before = await pixels(`lock-desktop-${tag}`);
    await lock();
    await ready();
    const during = await pixels(`lock-clock-${tag}`);
    const {width, height} = before;
    // below everything that is ours, next to it, and the mountain right under a digit
    const parts = [{x: 0, y: Math.round(height * 0.8), width, height: Math.floor(height * 0.2)},
        {x: 0, y: Math.round(height * 0.75), width: Math.round(width * 0.2), height: Math.round(height * 0.2)}];
    const moved = parts.map(part => difference(before, during, part));
    check('the picture is the desktop’s, pixel for pixel', moved.every(d => d.max === 0), JSON.stringify(moved));
    await unlock();

    // --- every wallpaper ---
    const folder = GLib.get_home_dir();
    const noise = (() => {
        let seed = 7;
        return () => (seed = (seed * 16807) % 2147483647) % 256;
    })();
    const grains = [];
    const made = {
        white: () => [255, 255, 255],
        black: () => [0, 0, 0],
        grey: () => [128, 128, 128],
        stripes: x => x % 80 < 40 ? [255, 255, 255] : [0, 0, 0],
        // blocks, not single pixels: colours are chosen by a picture 640 wide, and finer noise is grey in it
        noise: (x, y) => grains[(y >> 3) * 240 + (x >> 3)] ??= [noise(), noise(), noise()],
        halves: x => x < WIDTH / 2 ? [250, 250, 240] : [15, 15, 30],
    };
    const cases = Object.entries(made).map(([name, paint]) => [name, draw(`${folder}/${name}.png`, WIDTH, HEIGHT, paint), null]);
    const assets = {};
    const list = `${OUT}/lock-assets.txt`;
    if (GLib.file_test(list, GLib.FileTest.EXISTS)) {
        for (const line of new TextDecoder().decode(GLib.file_get_contents(list)[1]).trim().split('\n')) {
            const [file, ...rest] = line.split(' ');
            const {dir} = JSON.parse(rest.join(' '));
            GLib.spawn_command_line_sync(`cp -r ${dir} ${CACHE}/`);
            assets[file] = `${CACHE}/${GLib.path_get_basename(dir)}`;
        }
    }
    const stock = Gio.File.new_for_path('/usr/share/backgrounds').enumerate_children('standard::name', 0, null);
    for (let info; (info = stock.next_file(null));) {
        const file = `/usr/share/backgrounds/${info.get_name()}`;
        if (/\.(jpg|png|webp)$/.test(file))
            cases.push([info.get_name().replace(/\W.*/, ''), file, assets[file] ?? null]);
    }
    const settings = lockSettings();
    let turn = 0;
    for (const [name, file, depth] of cases) {
        const style = ['light', 'bold', 'stacked'][turn++ % 3];
        settings.set_string('clock-style', style);
        wallpaper(file);
        tell(file, depth);
        await sleep(300);
        await lock();
        await ready();
        await shot(`lock-on-${name}-${tag}`);
        dialog()._clock._hint.remove_all_transitions();
        dialog()._clock._hint.opacity = 255;
        const [large, small] = await measure(contrast, digits);
        const f = v => v.toFixed(1);
        log(`contrast ${name}, ${style}: digits ${f(large[1])} (least ${f(large[0])}), lines ${f(small[1])} (least ${f(small[0])})`);
        check(`${name}: can be read`, large[1] >= 2.9 && small[1] >= 4.4, `${large} ${small}`);
        await unlock();
    }

    // --- every style, both kinds of time, the smallest and largest ---
    wallpaper(picture);
    tell(picture, FOLDER);
    for (const [style, format, size] of [['light', '12h', 1.3], ['bold', '12h', 1], ['stacked', '24h', 1.3], ['stacked', '12h', 0.7], ['gnome', '24h', 1]]) {
        settings.set_string('clock-style', style);
        settings.set_double('clock-size', size);
        desktop.set_string('clock-format', format);
        await lock();
        await ready();
        if (style !== 'gnome')
            check(`${style}, ${format}: AM or PM is said`, /[AP]M$/.test(face()._date) === (format === '12h'), face()._date);
        else
            check('GNOME’s own clock', !dialog()._clock.has_clip && !face()._rows.length);
        await shot(`lock-style-${style}-${format}-${tag}`);
        await unlock();
    }
    settings.set_string('clock-style', 'light');
    desktop.set_boolean('clock-show-seconds', true);
    await lock();
    await ready();
    check('seconds are part of the clock, not of the date', /^\d+:\d\d:\d\d$/.test(face()._rows[0].text) && !face()._date.includes(':'),
        `${face()._rows[0].text} / ${face()._date}`);
    await shot(`lock-style-seconds-${tag}`);
    await unlock();
    desktop.reset('clock-show-seconds');
    for (const key of ['clock-style', 'clock-size'])
        settings.reset(key);
    desktop.reset('clock-format');

    // --- digits do not move when the minute changes ---
    await lock();
    await ready();
    const widths = ['11:11', '00:00', '23:59', '07:48'].map(text => {
        face()._rows[0].text = text;
        return face()._rows[0].width;
    });
    check('all digits have one width', new Set(widths).size === 1, widths);
    await unlock();

    // --- a full lock screen, large text, high contrast ---
    const music = player('A very long title that goes on and on, far beyond what a small card on a lock screen can show', 'Some Artist');
    const post = (title, body) => {
        const source = new MessageTray.Source({title, iconName: 'mail-unread-symbolic'});
        Main.messageTray.add(source);
        source.addNotification(new MessageTray.Notification({source, title: 'secret title', body}));
    };
    for (const [name, scale, contrasty] of [['normal', 1, false], ['large-text', 1.5, false], ['high-contrast', 1, true]]) {
        desktop.set_double('text-scaling-factor', scale);
        new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'}).set_boolean('high-contrast', contrasty);
        await sleep(300);
        await lock();
        await ready();
        dialog()._clock._hint.opacity = 255;
        const {x1, x2} = face()._card.actor.get_allocation_box();
        check(`${name}: the card fits`, face()._card.actor.visible && x1 > 0 && x2 < WIDTH, `${x1} ${x2}`);
        await shot(`lock-full-${name}-${tag}`);
        for (let i = 0; i < 2; i++)
            post(`App ${i}`, 'secret text');
        await sleep(600);
        await shot(`lock-news-${name}-${tag}`);
        for (let i = 2; i < 14; i++)
            post(`App ${i}`, 'secret text');
        await sleep(600);
        await shot(`lock-news-many-${name}-${tag}`);
        check(`${name}: nothing of a notification is in ours`, !/secret|App/.test(texts().join()));
        const news = dialog()._notificationsBox.get_allocation_box().y1;
        const last = Math.max(...face()._rows.map(row => row.get_transformed_position()[1] + row.height * 0.8));
        check(`${name}: a long list does not run into the clock`, last < news, `${last} ${news}`);
        Main.messageTray.getSources().forEach(source => source.destroy());
        await unlock();
    }
    music.stop();
    desktop.reset('text-scaling-factor');
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.interface'}).reset('high-contrast');

    // --- without animations everything is there at once ---
    desktop.set_boolean('enable-animations', false);
    await lock();
    await until(clockShown);
    check('animations off', face()._content.opacity === 255 && face()._rows.every(row => row.translation_y === 0));
    await unlock();
    desktop.reset('enable-animations');

    // --- films ---
    await sleep(500);
    await film(`lock-lock-${tag}`, async () => Main.screenShield.lock(true), {slow: 60, ms: 100});
    await until(() => Main.screenShield.active);
    await press(Clutter.KEY_Shift_L);
    await ready();
    await film(`lock-to-prompt-${tag}`, async () => press(Clutter.KEY_a), {slow: 60, ms: 50});
    await film(`lock-to-clock-${tag}`, async () => press(Clutter.KEY_Escape), {slow: 60, ms: 50});
    await film(`lock-unlock-${tag}`, async () => Main.screenShield.deactivate(true), {slow: 60, ms: 60});
    await until(() => !dialog());
    check('nothing of ours is left', !layer());
}
