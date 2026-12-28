// SPDX-License-Identifier: GPL-2.0-or-later
// Tiling: tiles and groups in a profile, put back at another resolution (G6).
// run: SIZE=1920x1080 SPIKE_HOME=/tmp/spaces-test-tiling
// run: SIZE=1280x720 SPIKE_HOME=/tmp/spaces-test-tiling
import {check, env, log, sleep, until} from '../harness/lib.js';
import {Apps, focus, rect, setup, tap} from './tiling/client.js';

export async function run() {
    const first = env('SIZE')[0] === '1920x1080';
    const {ext, tiling} = await setup({'side-by-side': false});
    const app = await new Apps('Tiles').start();
    const [a, b, c, d] = [await app.open('A'), await app.open('B', '500x300'), await app.open('C'), await app.open('D')];
    const session = ext._session;
    const tiles = () => tiling()._tiles;
    const finished = async () => {
        await until(() => !session.running, 15000);
        await sleep(1200);
    };
    const places = () => [a, b, c, d].map(rect).join(' | ');
    if (first) {
        for (const [w, key] of [[a, 'Left'], [b, 'tile-top-right'], [c, 'tile-bottom-right']]) {
            await focus(w);
            await tap(key);
        }
        tiles().setEdges([a, b, c], [[0, 0, 0.6, 1], [0.6, 0, 1, 0.4], [0.6, 0.4, 1, 1]], {all: true});
        await focus(d);
        await tap('Up');
        await sleep(600);
        const before = places();
        session.save(null, 'Tiles');
        log('saved', JSON.stringify(session._store.load(session.current).extras.tiling));
        for (const w of [a, b, c]) {
            await focus(w);
            await tap('Down');
        }
        check('all apart', !tiles().tiled.length && !tiles().group(a));
        session.restore();
        await finished();
        check('back in place', places() === before, `${places()} was ${before}`);
        check('exact, as the report says', session.entries.every(e => e.status === 'exact'), JSON.stringify(session.entries));
        check('and a group again', tiles().group(a)?.size === 3 && !tiles().group(d), tiles().group(a)?.size);
        session.restore();
        await finished();
        check('once more changes nothing', places() === before && tiles().group(a)?.size === 3, places());
        await focus(b);
        await tap('Down');
        check('the size from before tiling was kept', b.get_frame_rect().width === 500 && b.get_frame_rect().height === 300, rect(b));
        return;
    }
    check('nothing is tiled yet', !tiles().tiled.length);
    check('a profile is there', session.restore());
    await finished();
    const [w, h] = [1280, 720 - 32];
    check('the same fractions of a smaller screen', rect(a) === `8,40 ${Math.round(w * 0.6) - 12}x${h - 16}`, rect(a));
    const [ra, rb, rc] = [a, b, c].map(win => win.get_frame_rect());
    check('the gaps are whole', rb.x - ra.x - ra.width === 8 && rc.x === rb.x && rc.y - rb.y - rb.height === 8 && rb.x + rb.width === w - 8, places());
    check('and the group', tiles().group(a)?.size === 3, tiles().group(a)?.size);
    const profile = session._store.load(session.current);
    profile.extras.tiling = {tiles: [{window: 0, edges: [0, 0, 9, 1]}, 'x'], groups: [[0, 99]]};
    session._store.write(session.current, profile);
    session.restore();
    await finished();
    check('a damaged part is ignored', !session.running && !tiles().tiled.length && !tiles().group(a), tiles().tiled.length);
}
