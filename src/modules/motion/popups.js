// SPDX-License-Identifier: GPL-2.0-or-later
// Menus, quick settings and notifications: out of what they belong to, and back.
import St from 'gi://St';

import {BoxPointer} from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {CURVE, TIME} from '../../ui/motion.js';
import {retime} from './retime.js';

const SMALL = 0.94;

export class Popups {
    enable() {
        this._undo = [
            // open() and close() are the only users of ease(); no duration means shown without animation
            retime(BoxPointer.prototype, 'ease', function (params) {
                if (!params.duration) {
                    this.set_scale(1, 1); // it may be half open
                    return {};
                }
                const opening = !this._muteKeys;
                if (opening)
                    grow(this);
                // GNOME keeps clicks away until it is open, so opening has to be as short as closing
                return {
                    duration: TIME.quick,
                    mode: opening ? CURVE.enter : CURVE.leave,
                    scale_x: opening ? 1 : SMALL,
                    scale_y: opening ? 1 : SMALL,
                    onComplete: () => {
                        this.set_scale(1, 1);
                        params.onComplete();
                    },
                };
            }),
            retime(Main.messageTray._bannerBin, 'ease', params => {
                if (!params.duration)
                    return {};
                const coming = params.y === 0 || params.opacity === 255;
                return {duration: coming ? TIME.normal : TIME.quick, mode: coming ? CURVE.enter : CURVE.leave};
            }),
        ];
    }

    disable() {
        this._undo?.forEach(undo => undo());
        this._undo = null;
    }
}

// from the tip of its arrow
function grow(box) {
    const area = box.get_allocation_box(); // lays it out, which decides side and tip
    const [width, height] = area.get_size();
    const tip = box._arrowOrigin;
    box.set_pivot_point(...{
        [St.Side.TOP]: [tip / width, 0],
        [St.Side.BOTTOM]: [tip / width, 1],
        [St.Side.LEFT]: [0, tip / height],
        [St.Side.RIGHT]: [1, tip / height],
    }[box._arrowSide]);
    if (!box.get_transition('scale-x')) // else it was just closing: go on from there
        box.set_scale(SMALL, SMALL);
}
