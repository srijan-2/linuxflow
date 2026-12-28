// SPDX-License-Identifier: GPL-2.0-or-later
// Plugs the virtual monitors of the headless Shell in and out: a layout that leaves one out is applied through
// Mutter's own D-Bus interface, so everything after the cable itself is the real thing.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const NAME = 'org.gnome.Mutter.DisplayConfig';
const call = (method, args = null) => new Promise((resolve, reject) => Gio.DBus.session.call(
    NAME, '/org/gnome/Mutter/DisplayConfig', NAME, method, args, null, 0, -1, null, (bus, result) => {
        try {
            resolve(bus.call_finish(result).recursiveUnpack());
        } catch (e) {
            reject(e);
        }
    }));

// layout: connector -> x, or {x, primary}; the first one is the main one unless another says so
export async function plug(layout) {
    const [serial, monitors] = await call('GetCurrentState');
    const entries = Object.entries(layout).map(([name, at]) => [name, typeof at === 'number' ? {x: at} : at]);
    const main = entries.find(([, at]) => at.primary) ?? entries[0];
    const logical = entries.map(entry => {
        const [name, {x}] = entry;
        const [, modes] = monitors.find(([[connector]]) => connector === name);
        const mode = modes.find(m => m[6]['is-current']) ?? modes[0];
        return [x, 0, 1, 0, entry === main, [[name, mode[0], {}]]];
    });
    await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, 1, logical, {}]));
}

export const connectors = async () => (await call('GetCurrentState'))[1].map(([[name]]) => name);
