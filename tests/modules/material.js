// The optical glass: that it bends and lights what is behind it, follows it live, stays readable, and gives way.
// run: MODULES=glass,command
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {check, frameTimes, log, OUT, shot, sleep, SPACES, spaces, until} from '../harness/lib.js';

const background = new Gio.Settings({schema_id: 'org.gnome.desktop.background'});
const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
const PICTURES = '/usr/share/backgrounds';

// stripes, blocks and dots: straight lines show how the rim bends them
function pattern(name, paint) {
    const [width, height] = [1920, 1080];
    const bytes = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++)
            bytes.set(paint(x, y), (y * width + x) * 3);
    }
    const path = `${OUT}/${name}.png`;
    GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(bytes), GdkPixbuf.Colorspace.RGB, false, 8, width, height, width * 3)
        .savev(path, 'png', [], []);
    return path;
}

function wallpaper(path) {
    for (const key of ['picture-uri', 'picture-uri-dark'])
        background.set_string(key, `file://${path}`);
}

const COLOURS = [[230, 57, 70], [255, 183, 3], [6, 214, 160], [17, 138, 178], [131, 56, 236], [255, 255, 255]];

async function pixels(name) {
    await shot(name);
    return GdkPixbuf.Pixbuf.new_from_file(`${OUT}/${name}.png`);
}

const at = (pixbuf, x, y) => {
    const i = Math.round(y) * pixbuf.rowstride + Math.round(x) * pixbuf.n_channels;
    return Array.from(pixbuf.read_pixel_bytes().toArray().slice(i, i + 3)); // a typed array would round in map()
};

export async function run() {
    const stripes = pattern('material-stripes', (x, y) => COLOURS[Math.floor((x + y * 0.6) / 44) % COLOURS.length]);
    const white = pattern('material-white', (x, y) => (x % 64 < 4 || y % 64 < 4) ? [120, 120, 120] : [255, 255, 255]);
    const ext = await spaces('glass', 'command');
    Main.overview.hide();
    const theme = ext._theme;
    const glass = ext._modules.get('glass');
    check('glass runs', !!glass, [...ext._modules.errors.values()].join());
    const {contrast} = await import(Main.extensionManager.lookup(SPACES).dir.get_child('ui/tokens.js').get_uri());

    // three thicknesses, each with text
    const cards = [['sp-surface-low', 260, 90, 'thin'], ['sp-surface', 420, 200, 'regular'], ['sp-surface-raised', 520, 300, 'thick']];
    let x = 120;
    const actors = cards.map(([cls, width, height, text]) => {
        const box = new St.Widget({style_class: cls, width, height, x, y: 420, reactive: true, track_hover: true,
            layout_manager: new Clutter.BinLayout()});
        box.add_child(new St.Label({text: `${text} glass, readable text`, style_class: 'sp-title',
            x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER}));
        x += width + 80;
        Main.uiGroup.add_child(box);
        theme.backdrop(box);
        return box;
    });
    const big = actors[2];

    const scenes = {stripes, white, dark: `${PICTURES}/Northan_lights_by_mizuno.webp`,
        colourful: `${PICTURES}/Rainbow_lightbulb_by_Daniel_Micallef.png`, photo: `${PICTURES}/Monument_valley_by_orbitelambda.jpg`};
    for (const scheme of ['dark', 'light']) {
        desktop.set_string('color-scheme', `prefer-${scheme}`);
        for (const [name, path] of Object.entries(scenes)) {
            wallpaper(path);
            await sleep(1200);
            const picture = await pixels(`material-${name}-${scheme}`);
            // beside the text, where the glass is flat: the hardest a letter can meet
            const inks = theme.tokens.ink;
            // near the top, where the sheen is, and low down
            const worst = Math.min(...[0.08, 0.2, 0.72].flatMap(share => [...Array(24).keys()].map(i =>
                contrast(inks, at(picture, big.x + 60 + i * 17, big.y + big.height * share)))));
            check(`${scheme}, ${name}: text stands out from the glass`, worst >= 4.5, worst.toFixed(2));
        }
    }
    desktop.set_string('color-scheme', 'prefer-dark');
    wallpaper(stripes);
    await sleep(1200);
    check('the surfaces are glassed', actors.every(a => a.has_style_class_name('sp-glassed')));

    // bending: the same picture with no refraction differs at the rim and not in the middle
    const set = async values => {
        theme.material = {...theme.tokens.material, ...values};
        await sleep(600);
    };
    const bent = await pixels('material-bent');
    await set({refraction: 0});
    const straight = await pixels('material-straight');
    const difference = (dx, dy) => [...Array(40).keys()].reduce((sum, i) => {
        const [a, b] = [bent, straight].map(p => at(p, big.x + dx + i * 7, big.y + dy));
        return sum + a.reduce((s, v, k) => s + Math.abs(v - b[k]), 0);
    }, 0) / 40;
    const [rim, middle] = [difference(80, 9), difference(80, 90)];
    check('the rim bends the picture, the middle does not', rim > 12 && middle < rim / 4, `rim ${rim.toFixed(1)}, middle ${middle.toFixed(1)}`);
    await set({refraction: 1});

    // live: what moves behind shows through at once
    const mover = new St.Widget({style: 'background-color: #ffffff;', x: big.x + 40, y: big.y + 40, width: 120, height: 120});
    const before = at(await pixels('material-before'), big.x + 100, big.y + 100);
    global.window_group.add_child(mover);
    await sleep(400);
    const after = at(await pixels('material-after'), big.x + 100, big.y + 100);
    check('a change behind the glass shows through', after.some((v, i) => Math.abs(v - before[i]) > 10), `${before} ${after}`);
    mover.destroy();

    // pointer over it: the light wakes
    const calm = at(await pixels('material-calm'), big.x + big.width / 2, big.y + 4);
    big.add_style_pseudo_class('hover');
    big.hover = true;
    await sleep(600);
    const awake = at(await pixels('material-hover'), big.x + big.width / 2, big.y + 4);
    check('under the pointer the glass catches more light', awake.reduce((a, b) => a + b) > calm.reduce((a, b) => a + b), `${calm} ${awake}`);
    big.hover = false;
    await sleep(500);

    // with the keyboard inside, as under the pointer; and with the pointer pressed, less
    const inner = new St.Button({can_focus: true, width: 40, height: 30});
    big.add_child(inner);
    inner.grab_key_focus();
    await sleep(600);
    const focused = at(await pixels('material-focus'), big.x + big.width / 2, big.y + 2);
    check('the keyboard inside wakes it too', focused.reduce((a, b) => a + b) > calm.reduce((a, b) => a + b), `${calm} ${focused}`);
    global.stage.set_key_focus(null);
    inner.destroy();

    // the fallback
    await set({optical: false});
    check('frosted fallback leaves the surface painted', actors.every(a => !a.has_style_class_name('sp-glassed')));
    await shot('material-frosted');
    await set({optical: true});
    check('and optical again', actors.every(a => a.has_style_class_name('sp-glassed')));

    // for the eye: blocks of colour sliding under all three, on a photograph
    wallpaper(scenes.photo);
    await sleep(1200);
    const blocks = [[230, 57, 70], [255, 255, 255], [6, 214, 160]].map(([r, g, b], i) => {
        const block = new St.Widget({style: `background-color: rgb(${r},${g},${b});`, width: 90, height: 420, x: -120 - i * 260, y: 360});
        global.window_group.add_child(block);
        return block;
    });
    // stepped by hand: the headless clock would be done with an animation before the second picture
    for (let i = 0; i < 48; i++) {
        blocks.forEach((block, k) => (block.x = -100 + i * 42 - k * 260));
        await sleep(60);
        await shot(`material-frame-${String(i).padStart(2, '0')}`);
    }
    const ffmpeg = Gio.Subprocess.new(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', '16', '-i',
        `${OUT}/material-frame-%02d.png`, '-pix_fmt', 'yuv420p', `${OUT}/material-live.mp4`], Gio.SubprocessFlags.NONE);
    await new Promise(done => ffmpeg.wait_async(null, done));
    for (let i = 0; i < 48; i++)
        Gio.File.new_for_path(`${OUT}/material-frame-${String(i).padStart(2, '0')}.png`).delete(null);
    blocks.forEach(block => block.destroy());
    wallpaper(stripes);
    await sleep(800);

    // cost of a frame while everything behind moves
    const wave = new St.Widget({style: 'background-color: rgba(255,255,255,0.4);', width: 200, height: 1080});
    global.window_group.add_child(wave);
    const cost = async () => frameTimes(async () => {
        for (let i = 0; i < 4; i++) {
            wave.ease({x: i % 2 ? 0 : 1700, duration: 700});
            await sleep(750);
        }
    });
    const optical = await cost();
    await set({optical: false});
    const frosted = await cost();
    await set({optical: true});
    log(`note: frame cost ms, median/95%: optical ${optical.median.toFixed(2)}/${optical.p95.toFixed(2)}, frosted ${frosted.median.toFixed(2)}/${frosted.p95.toFixed(2)}`);
    check('optical glass keeps to the frame budget', optical.median < 8, optical.median);
    wave.destroy();

    actors.forEach(a => a.destroy());

    // GNOME's banner: it has margins, comes in moving and grows. The glass must end up exactly under it.
    const box = actor => [...actor.get_transformed_position(), ...actor.get_transformed_size()].map(Math.round);
    const panes = (actor = global.stage) => [...actor.name === 'sp-backdrop' ? [actor] : [], ...actor.get_children().flatMap(panes)];
    const under = (surface, what) => {
        const [x, y, w, h] = box(surface);
        const found = panes().map(box).map(([px, py, pw, ph]) => [px + 60, py + 60, pw - 120, ph - 120]);
        check(`the glass is exactly under ${what}`, found.some(b => b.every((v, i) => Math.abs(v - [x, y, w, h][i]) <= 2)),
            `surface ${[x, y, w, h]}, glass ${found.map(b => `[${b}]`)}`);
    };
    const source = new MessageTray.Source({title: 'Calendar', iconName: 'x-office-calendar-symbolic'});
    Main.messageTray.add(source);
    const notification = new MessageTray.Notification({source, title: 'Design review',
        body: 'Room 4, in ten minutes. Bring the glass samples.', urgency: MessageTray.Urgency.CRITICAL});
    ['Snooze', 'Open'].forEach(label => notification.addAction(label, () => {}));
    source.addNotification(notification);
    await sleep(1500);
    Main.messageTray._expandBanner?.(false);
    await sleep(1500);
    const banner = Main.messageTray._banner;
    under(banner, 'the banner');
    // the theme makes it 34em wide: the glass under it must not widen it
    check('the banner keeps its own width', banner.width < global.stage.width * 0.45, banner.width);
    await shot('material-banner');
    source.destroy();
    await sleep(800);

    // search, over the stripes
    const palette = ext._modules.get('command')._palette;
    for (const scheme of ['dark', 'light']) {
        desktop.set_string('color-scheme', `prefer-${scheme}`);
        await sleep(500);
        palette.open('set');
        await sleep(900);
        under(palette._panel, `the search palette, ${scheme}`);
        await shot(`material-search-${scheme}`);
        palette.close();
        await sleep(500);
    }
}
