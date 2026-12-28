// SPDX-License-Identifier: GPL-2.0-or-later
// Gives an animation of GNOME's another pace without copying the function that starts it.
// target[method] is ease(params), ease(value, params) or ease_property(name, value, params); change(params, ...values)
// returns what to replace in params. Returns what undoes it.
export function retime(target, method, change) {
    const own = Object.hasOwn(target, method);
    const original = target[method];
    target[method] = function (...args) {
        const params = args.pop();
        original.call(this, ...args, {...params, ...change.call(this, params, ...args)});
    };
    return () => {
        if (own)
            target[method] = original;
        else
            delete target[method]; // it was inherited
    };
}
