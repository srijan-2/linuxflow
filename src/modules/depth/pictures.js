// SPDX-License-Identifier: GPL-2.0-or-later
// The pictures in use and what is made from them: lighter and darker versions, small ones, the depth map.
// Everything is made once, outside the Shell, one at a time, and found again by path, date and size of the picture.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {PHASES} from './maths.js';
import {DEPTH_CACHE, LIGHT_CACHE, MODEL, modelInstalled, PYTHON} from './paths.js';

const VERSION = 1; // change it with prepare.js, or old files stay in use
const PATIENCE = 120; // s for one job

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async', 'communicate_utf8_finish');
Gio._promisify(Gio.File.prototype, 'query_info_async', 'query_info_finish');

const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
// the caches drop what was not used for longest
const touch = path => Gio.File.new_for_path(path)
    .set_attribute_uint64('time::modified', GLib.get_real_time() / 1e6, Gio.FileQueryInfoFlags.NONE, null);

export class Pictures {
    // changed() is called whenever a picture got further
    constructor(scripts, changed) {
        this._scripts = scripts;
        this._changed = changed;
        this._all = new Map(); // uri -> picture
        this._cancellable = new Gio.Cancellable();
        this._queue = Promise.resolve();
    }

    destroy() {
        this._cancellable.cancel();
        this._all.clear();
    }

    // {uri, original, state: loading|ready|missing, depth: folder or null}; graded: with every light of the day
    get(uri, graded) {
        let picture = this._all.get(uri);
        if (picture && (picture.graded || !graded))
            return picture;
        picture ??= {uri, state: 'loading', depth: null};
        picture.graded = graded;
        this._all.set(uri, picture);
        this._make(picture).catch(e => {
            if (this._cancellable.is_cancelled())
                return;
            picture.state = 'missing';
            console.debug(`Spaces: a wallpaper cannot be used: ${e.message}`); // debug: may name the file
            this._changed();
        });
        return picture;
    }

    // by day until the others are made
    file(picture, phase, small) {
        return `${picture.folder}/${picture.light ? phase : 'day'}${small ? '-small' : ''}.png`;
    }

    keepOnly(uris) {
        for (const uri of [...this._all.keys()].filter(u => !uris.has(u)))
            this._all.delete(uri);
    }

    // 'WxH' that covers every monitor
    set screen(size) {
        if (size === this._screen)
            return;
        this._screen = size;
        this._all.clear();
    }

    async _make(picture) {
        const file = Gio.File.new_for_uri(picture.uri);
        const info = await file.query_info_async('standard::size,standard::content-type,time::modified',
            Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, this._cancellable);
        picture.original = file.get_path();
        if (!picture.original || !info.get_content_type().startsWith('image/'))
            throw new Error('not a local picture');
        const key = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, [VERSION, picture.uri, info.get_size(),
            info.get_modification_date_time().to_unix(), this._screen].join(' '), -1).slice(0, 32);

        const folder = `${LIGHT_CACHE}/${key}`;
        const {graded} = picture;
        const phases = graded ? PHASES : ['day'];
        const names = phases.flatMap(p => [p, `${p}-small`]).filter(name => !exists(`${folder}/${name}.png`));
        if (names.length)
            await this._run(['gjs', '-m', `${this._scripts}/prepare.js`, picture.original, this._screen, folder, ...names]);
        touch(folder);
        picture.folder = folder;
        picture.light = graded;
        picture.state = 'ready';
        this._changed();

        const link = `${DEPTH_CACHE}/links/${key}`;
        if (!exists(`${link}/meta.json`)) {
            if (!modelInstalled() || this._all.get(picture.uri) !== picture)
                return;
            try {
                await this._run([PYTHON, '-I', `${this._scripts}/helper/cut.py`, '--model', MODEL, '--screen', this._screen,
                    '--cache', DEPTH_CACHE, '--key', key, '--', picture.original]);
            } catch (e) {
                if (!this._cancellable.is_cancelled())
                    console.warn(`Spaces: no depth for a wallpaper: ${e.message}`);
                return; // flat, until the next login or a change of the file
            }
        }
        picture.depth = GLib.file_read_link(link).replace('..', DEPTH_CACHE);
        touch(picture.depth);
        this._changed();
    }

    _run(argv) {
        const job = this._queue.then(() => this._runNow(argv));
        this._queue = job.catch(() => {});
        return job;
    }

    async _runNow(argv) {
        this._cancellable.set_error_if_cancelled();
        const process = Gio.Subprocess.new(['nice', '-n', '19', ...argv],
            Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        let late = 0;
        const stop = this._cancellable.connect(() => process.force_exit());
        const timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, PATIENCE, () => {
            late = 1;
            process.force_exit();
            return GLib.SOURCE_CONTINUE; // removed below
        });
        try {
            const [out] = await process.communicate_utf8_async(null, null);
            if (!process.get_successful())
                throw new Error(late ? 'it took too long' : out.trim() || 'the helper stopped');
        } finally {
            GLib.source_remove(timer);
            if (stop)
                this._cancellable.disconnect(stop);
        }
    }
}
