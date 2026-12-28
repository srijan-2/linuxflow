// Spike 2: can the native strip become larger named cards, and be cleanly reverted?
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Thumb from 'resource:///org/gnome/shell/ui/workspaceThumbnail.js';

const SCALE = 224 / 1920, LABEL = 28;

function apply(Main) {
    const strip = Main.overview._overview.controls._thumbnailsBox;
    const proto = Thumb.ThumbnailsBox.prototype;
    const inj = new InjectionManager();
    const labels = [];
    const oldScale = strip._maxThumbnailScale;

    inj.overrideMethod(proto, 'vfunc_get_preferred_height', orig => function (w) {
        return orig.call(this, w).map(h => h + LABEL);
    });
    inj.overrideMethod(proto, 'vfunc_allocate', orig => function (box) {
        const inner = box.copy();
        inner.y2 -= LABEL;
        // GNOME centres the row assuming cards are maxScale wide, so shrink maxScale to fit
        const n = this._thumbnails.length;
        const node = this.get_theme_node();
        const free = node.get_content_box(inner).get_width() - (n - 1) * node.get_length('spacing');
        this._maxThumbnailScale = Math.min(SCALE, free / n / this._porthole.width);
        orig.call(this, inner);
        this._maxThumbnailScale = SCALE;
        this.set_allocation(box);
        this._thumbnails.forEach((t, i) => {
            if (!labels[i]) {
                labels[i] = new St.Label({style: 'color: white; text-align: center;'});
                this.add_child(labels[i]);
            }
            labels[i].text = `${i + 1}  ${['Code', 'Web', 'Music'][i] ?? 'Workspace'}`;
            const a = t.get_allocation_box();
            const [sx] = t.get_scale();
            labels[i].allocate(new Clutter.ActorBox({
                x1: a.x1, x2: a.x1 + Math.round(a.get_width() * sx),
                y1: box.get_height() - LABEL + 4, y2: box.get_height(), // children are strip-local
            }));
        });
        labels.forEach((l, i) => (l.visible = i < this._thumbnails.length));
    });

    strip._maxThumbnailScale = SCALE;
    // the overview caps the strip at screenHeight * maxThumbnailScale; leave room for names
    Object.defineProperty(strip, 'maxThumbnailScale',
        {configurable: true, get: () => SCALE + LABEL / global.stage.height});
    strip._updateShouldShow = function () {
        if (!this._shouldShow) {
            this._shouldShow = true;
            this.notify('should-show');
        }
    };
    strip._updateShouldShow();
    strip.queue_relayout();

    return () => {
        inj.clear();
        labels.forEach(l => l.destroy());
        strip._maxThumbnailScale = oldScale;
        delete strip.maxThumbnailScale;
        delete strip._updateShouldShow;
        strip._updateShouldShow();
        strip.queue_relayout();
    };
}

export async function run({Main, Shell, Gio, GLib, sleep, log, openWindow}) {
    const wm = global.workspace_manager;
    new Gio.Settings({schema_id: 'org.gnome.mutter'}).set_boolean('dynamic-workspaces', false);
    openWindow('alpha');
    openWindow('beta');
    await sleep(3000);

    const shot = async name => {
        const stream = Gio.File.new_for_path(`${GLib.getenv('OUT')}/${name}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        const s = new Shell.Screenshot();
        await new Promise(r => s.screenshot(false, stream, (o, res) => (o.screenshot_finish(res), r())));
        stream.close(null);
    };
    const count = async n => {
        while (wm.n_workspaces < n)
            wm.append_new_workspace(false, global.get_current_time());
        while (wm.n_workspaces > n)
            wm.remove_workspace(wm.get_workspace_by_index(wm.n_workspaces - 1), global.get_current_time());
        await sleep(1200);
    };
    const report = tag => {
        const strip = Main.overview._overview.controls._thumbnailsBox;
        const t = strip._thumbnails[0];
        log(tag, 'n', strip._thumbnails.length, 'strip', Math.round(strip.width), 'x', Math.round(strip.height),
            'card', t ? Math.round(t.width * t.get_scale()[0]) : 0, 'visible', strip.visible);
        const last = strip._thumbnails.at(-1);
        const right = last.get_transformed_position()[0] + last.get_transformed_size()[0];
        log(tag, 'first-left', Math.round(t.get_transformed_position()[0]), 'last-right', Math.round(right));
    };

    Main.overview.show();
    await count(4);
    report('native');
    await shot('native');
    const revert = apply(Main);
    for (const n of [4, 1, 10]) {
        await count(n);
        report('patched');
        await shot(`patched-${n}`);
    }
    Main.overview.hide();
    await sleep(800);
    Main.overview.show();
    await sleep(1200);
    report('reopened');
    revert();
    await count(4);
    report('reverted');
    await shot('reverted');
}
