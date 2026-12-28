// Every module at once: starts clean, works together, survives turning any one off, leaves nothing behind.
// run: SIZE=1920x1080
// run: SIZE=1280x720 EXTRA=ubuntu-dock@ubuntu.com,tiling-assistant@ubuntu.com
// run: SIZE=1920x1080,1280x720
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {check, env, press, shot, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';

// GNOME fills its app grid once, whenever it finds the time, so that does not count
// GNOME leaves closed apps in its hidden dash until it is looked at. Taken now, because Ubuntu Dock puts its own in place.
const dash = Main.overview.dash;

// -> Map of place in the tree -> how many actors are there
function tally(actor, path = '', out = new Map()) {
    if (actor === Main.overview._overview.controls.appDisplay)
        return out;
    const here = `${path}/${actor.constructor.name}.${actor.style_class ?? ''}`;
    out.set(here, (out.get(here) ?? 0) + 1);
    actor.get_children().forEach(child => tally(child, here, out));
    return out;
}

export async function run({openWindow, windows}) {
    for (const id of env('EXTRA'))
        await toggle(id);
    await sleep(1500);
    const {MODULES} = await import(Main.extensionManager.lookup(SPACES).dir.get_child('modules/index.js').get_uri());
    const names = Object.keys(MODULES);
    const label = `${env('SIZE').join('+')}${env('EXTRA').length ? ' with other extensions' : ''}`;

    // the same round twice: what GNOME creates on demand is there after the first, so growth in the second is ours
    const left = [];
    for (const round of [1, 2]) {
        await use(names, `${label}, round ${round}`, openWindow, windows);
        left.push([tally(Main.uiGroup), St.ThemeContext.get_for_stage(global.stage).get_theme().get_custom_stylesheets().length]);
    }
    const [before, after] = left.map(([places]) => [...places.values()].reduce((a, b) => a + b));
    const grown = [...left[1][0]].filter(([place, n]) => n > (left[0][0].get(place) ?? 0))
        .map(([place, n]) => `${left[0][0].get(place) ?? 0}->${n} ${place.split('/').slice(-4).join('/')}`);
    check('no actors left behind', after <= before, `${before} -> ${after}: ${grown.slice(0, 12).join('  ')}`);
    check('no stylesheets left behind', left[1][1] === left[0][1], `${left[0][1]} -> ${left[1][1]}`);
}

async function use(names, label, openWindow, windows) {
    Main.overview.hide();
    const ext = await spaces(...names);
    await sleep(2000);
    check(`${label}: every module starts`, ext._modules.errors.size === 0 && names.every(n => ext._modules.get(n)),
        JSON.stringify([...ext._modules.errors]));
    ['a', 'b', 'c'].forEach(openWindow);
    check('windows open', await until(() => windows().length >= 3));
    await sleep(1000);
    await shot(`together-${env('SIZE').join('+')}`);
    await press(Clutter.KEY_Super_L);
    check('overview opens', await until(() => Main.overview.visible));
    await sleep(800);
    await shot(`together-overview-${env('SIZE').join('+')}`);
    await press(Clutter.KEY_Super_L);
    check('overview closes', await until(() => !Main.overview.visible));

    const w = windows()[0];
    w.minimize();
    await sleep(100);
    w.unminimize();
    await sleep(1200);
    const actor = w.get_compositor_private();
    check('a window minimised and restored at once is whole again', actor.visible && actor.opacity === 255 &&
        actor.scale_x === 1 && actor.translation_y === 0 && !actor.get_effects().length,
        `${actor.visible} ${actor.opacity} ${actor.scale_x} ${actor.translation_y} ${actor.get_effects().length}`);

    for (const name of names) {
        ext._settings.set_boolean(`module-${name}`, false);
        await sleep(400);
        const rest = names.filter(n => n !== name);
        check(`${name} off: the others go on`, !ext._modules.get(name) && rest.every(n => ext._modules.get(n)));
        ext._settings.set_boolean(`module-${name}`, true);
        await sleep(400);
        check(`${name} on again`, !!ext._modules.get(name), ext._modules.errors.get(name));
    }

    windows().forEach(win => win.delete(global.get_current_time()));
    await until(() => !windows().length);
    await toggle(SPACES, false);
    dash._redisplay();
    await sleep(1500);
}
