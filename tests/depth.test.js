// GSETTINGS_BACKEND=memory gjs -m tests/depth.test.js
// The pure parts of Depth and its two helpers. The one that needs the depth model runs only if told where to find
// both: SPACES_DEPTH_PYTHON (a Python with onnxruntime, numpy and pillow) and SPACES_DEPTH_MODEL (model.onnx).
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {cover, fromSet, grade, GRADES, light, PHASES, uncovered} from '../src/modules/depth/maths.js';

const check = (name, ok, got = '') => {
    print(ok ? 'ok  ' : 'FAIL', name, ok ? '' : got);
    if (!ok)
        imports.system.exit(1);
};
const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_path();
const run = (...argv) => {
    const process = Gio.Subprocess.new(argv.map(String), Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const [, out] = process.communicate_utf8(null, null);
    return {ok: process.get_successful(), out: out.trim()};
};
const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
const temporary = GLib.dir_make_tmp('spaces-depth-XXXXXX');

// --- light ---
const at = (hour, morning = 7, evening = 19) => {
    const {from, to, t} = light(hour, morning, evening);
    return t === 0 ? from : `${from} ${to} ${t.toFixed(2)}`;
};
check('noon, midnight, dawn and dusk', [at(12), at(0), at(7), at(19), at(23.99)].join() === 'day,night,dawn,dusk,night');
check('half way', at(6.5) === 'night dawn 0.50' && at(18.5) === 'day dusk 0.50', at(6.5));
check('waits all morning, not in steps', light(8, 7, 19).wait === 10 * 3600, light(8, 7, 19).wait);
check('waits over midnight', light(20, 7, 19).wait === 10 * 3600, light(20, 7, 19).wait);
let smooth = true, awake = true;
for (let morning = 4; morning <= 10; morning += 0.5) {
    for (let evening = 15; evening <= 22; evening += 0.5) {
        const share = hour => {
            const {from, to, t} = light(hour, morning, evening);
            return PHASES.map(p => (p === from) * (1 - t) + (p === to) * t);
        };
        for (let minute = 0; minute < 1440; minute++) {
            const [a, b] = [share(minute / 60), share((minute + 1) % 1440 / 60)];
            smooth &&= a.every((v, i) => Math.abs(v - b[i]) < 0.04);
            awake &&= light(minute / 60, morning, evening).wait > 0;
        }
    }
}
check('never jumps, whatever the hours', smooth);
check('always knows when it changes next', awake);
let hour = 5.9, wakes = 0;
while (hour < 24) {
    hour += light(hour, 7, 19).wait / 3600;
    wakes++;
}
check('some 240 changes a day, not more', wakes > 200 && wakes < 260, wakes);
check('gaps in a set continue the one before', ['dawn', 'day', 'dusk', 'night'].map(p => fromSet({day: 'd', night: 'n'}, p)).join() === 'n,d,d,n');
check('an empty set', fromSet({}, 'day') === null);

// --- sizes ---
const sizes = [[3840, 2160, 1920, 1080], [4000, 3000, 1920, 1080], [2001, 8000, 1366, 768], [3480, 2160, 1920, 1200], [800, 600, 1920, 1080]];
check('covers the screen, centred on whole pixels', sizes.slice(0, 4).every(([w, h, W, H]) => {
    const [a, b] = cover(w, h, W, H);
    return a >= W && b >= H && (a === W || b === H) && (a - W) % 2 === 0 && (b - H) % 2 === 0;
}));
check('small pictures are not enlarged', cover(800, 600, 1920, 1080).join() === '800,600');
const python = run('python3', '-I', '-B', '-c', `import sys; sys.path.insert(0, sys.argv[1]); from cut import cover
print(';'.join(','.join(map(str, cover(*s))) for s in ${JSON.stringify(sizes)}))`, `${root}/src/modules/depth/helper`);
check('the Python helper agrees', python.out === sizes.map(s => cover(...s).join()).join(';'), python.out);
const screen = {x: 0, y: 30, width: 1000, height: 1000};
const part = (...r) => uncovered(screen, r.map(([x, y, width, height]) => ({x, y, width, height})));
check('covered area', part() === 1 && part([0, 30, 500, 1000]) === 0.5 && part([0, 0, 500, 2000], [500, 0, 500, 2000]) === 0 &&
    part([0, 30, 600, 1000], [400, 30, 600, 1000]) === 0 && part([2000, 0, 10, 10]) === 1);

// --- light in a picture ---
const pixels = Uint8Array.from({length: 256 * 4 * 3 + 40}, (_, i) => i % 256);
const day = Uint8Array.from(pixels), night = Uint8Array.from(pixels);
grade(day, 256, 4, 768, 3, GRADES.day);
grade(night, 256, 4, 768, 3, GRADES.night);
check('day changes nothing but noise', day.every((v, i) => Math.abs(v - pixels[i]) <= 1));
const mean = a => a.slice(0, 3072).reduce((x, y) => x + y) / 3072;
check('night is much darker', mean(night) < mean(pixels) * 0.6, `${mean(night)} ${mean(pixels)}`);
check('nothing outside the picture is touched', night.slice(3072).join() === pixels.slice(3072).join());

// --- prepare.js ---
const picture = `${temporary}/A picture.png`;
const w = 2600, h = 1400;
const scene = new Uint8Array(w * h * 3); // sky, and a dark hill in front
for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
        const hill = y > 420 + ((x - 1300) / 45) ** 2;
        scene.set(hill ? [40 + (x * y) % 23, 60, 30] : [150, 180 - y / 20, 220], (y * w + x) * 3);
    }
}
GdkPixbuf.Pixbuf.new_from_bytes(scene, GdkPixbuf.Colorspace.RGB, false, 8, w, h, w * 3).savev(picture, 'png', [], []);
const prepare = (file, folder, ...names) => run('gjs', '-m', `${root}/src/modules/depth/prepare.js`, file, '1920x1080', folder, ...names);
const light1 = `${temporary}/light/one`;
check('makes what it is asked for', prepare(picture, light1, 'day', 'night', 'day-small').ok &&
    ['day', 'night', 'day-small'].every(n => exists(`${light1}/${n}.png`)) && !exists(`${light1}/dusk.png`));
const [, madeWidth, madeHeight] = GdkPixbuf.Pixbuf.get_file_info(`${light1}/night.png`);
check('no larger than the screen needs', [madeWidth, madeHeight].join() === cover(w, h, 1920, 1080).join(), `${madeWidth} ${madeHeight}`);
GLib.file_set_contents(`${temporary}/broken.png`, 'no picture');
check('refuses a broken picture', !prepare(`${temporary}/broken.png`, `${temporary}/light/broken`, 'day').ok && !exists(`${temporary}/light/broken`));
run('truncate', '-s', '500M', `${light1}/dawn.png`); // takes no space, counts as large
run('touch', '-d', '2020-01-01', light1);
check('drops what was not used for longest when there is too much', prepare(picture, `${temporary}/light/two`, 'day').ok && !exists(light1) && exists(`${temporary}/light/two`));

// --- cut.py ---
const [interpreter, model] = ['SPACES_DEPTH_PYTHON', 'SPACES_DEPTH_MODEL'].map(name => GLib.getenv(name));
const cache = `${temporary}/depth`;
const cut = (file, python3, ...more) => {
    const {ok, out} = run(python3, '-I', '-B', `${root}/src/modules/depth/helper/cut.py`, '--model', model ?? 'none',
        '--screen', '1920x1080', '--cache', cache, ...more, '--', file);
    return {ok, ...JSON.parse(out)};
};
const folders = () => run('ls', '-A', cache).out.split('\n').filter(n => n !== 'links');
run('truncate', '-s', '300M', `${temporary}/huge.png`);
const huge = cut(`${temporary}/huge.png`, 'python3');
check('refuses a huge file before reading it', !huge.ok && huge.error === 'the file is too large', JSON.stringify(huge));
check('refuses an odd key', cut(picture, 'python3', '--key', '../../x').error === 'bad key');
if (!interpreter || !model) {
    print('skipped: the depth model (set SPACES_DEPTH_PYTHON and SPACES_DEPTH_MODEL to test it)');
} else {
    const made = cut(picture, interpreter, '--key', '0123456789abcdef');
    check('makes depth data', made.ok && ['depth.png', 'foreground.png', 'meta.json'].every(f => exists(`${made.dir}/${f}`)), made.error);
    const meta = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${made.dir}/meta.json`)[1]));
    print('    ', JSON.stringify(meta));
    check('with sensible numbers', meta.version === 1 && meta.size.join() === cover(w, h, 1920, 1080).join() && meta.threshold > 0 &&
        meta.clock.covered < 0.45 && meta.clock.brightness > 0.3 && meta.focal.every(v => v > 0 && v < 1) && meta.colours.every(c => /^#[0-9a-f]{6}$/.test(c)));
    const front = GdkPixbuf.Pixbuf.new_from_file(`${made.dir}/foreground.png`);
    check('the cut-out has the size of the picture', front.has_alpha && [front.width, front.height].join() === meta.size.join());
    const alpha = (x, y) => front.get_pixels()[Math.round(y * front.height) * front.rowstride + Math.round(x * front.width) * 4 + 3];
    check('sky away, hill there', alpha(0.1, 0.1) === 0 && alpha(0.5, 0.8) === 255, `${alpha(0.1, 0.1)} ${alpha(0.5, 0.8)}`);
    check('found by its key', exists(`${cache}/links/0123456789abcdef/meta.json`));
    run('cp', picture, `${temporary}/same.png`);
    run('mkdir', `${cache}/.new-left-over`);
    const again = GLib.get_monotonic_time();
    check('the same picture under another name is not done again', cut(`${temporary}/same.png`, 'python3').dir === made.dir); // a Python that could not
    print('     found again in', Math.round((GLib.get_monotonic_time() - again) / 1000), 'ms');
    check('leftovers are cleaned up', folders().length === 1, folders());
    const failed = cut(`${temporary}/broken.png`, interpreter);
    check('refuses a broken picture without naming it', !failed.ok && !failed.error.includes('/'), failed.error);
    check('and leaves nothing', folders().length === 1, folders());
    run('touch', '-d', '2020-01-01', made.dir);
    const other = cut('/usr/share/backgrounds/Fuji_san_by_amaral.png', interpreter, '--limit', '1');
    check('drops the oldest beyond the limit, and links to it', folders().length === 1 && !exists(made.dir) && exists(other.dir) &&
        run('ls', `${cache}/links`).out === '', folders());
}
run('rm', '-rf', temporary);
