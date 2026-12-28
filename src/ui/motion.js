// SPDX-License-Identifier: GPL-2.0-or-later
// Shared timing. actor.ease() already picks up from wherever a running animation is,
// and finishes at once when animations are turned off.
import Clutter from 'gi://Clutter';
import St from 'gi://St';

export const TIME = {quick: 120, normal: 200, slow: 320}; // ms
export const CURVE = {
    enter: Clutter.AnimationMode.EASE_OUT_CUBIC, // arriving, and anything that answers a click
    leave: Clutter.AnimationMode.EASE_IN_QUAD,
    move: Clutter.AnimationMode.EASE_OUT_QUINT, // already on screen, going somewhere else
};

export const reduced = () => !St.Settings.get().enable_animations;
