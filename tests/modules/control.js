// Control: shared start-up for the control tests, then switches, lifecycle and settings that are broken.
// run: GLASS=0
// run: GLASS=1
import {check, env, sleep, SPACES, spaces, toggle, until} from '../harness/lib.js';

export const prefix = `control${env('GLASS')[0] === '1' ? '-glass' : ''}`;
export const part = (ext, name) => ext._modules.get('control')?._parts.get(name);

// Spaces with Control (and Glass when asked), only these control parts on. Returns the extension.
export async function start(parts) {
    const ext = await spaces('control', ...env('GLASS')[0] === '1' ? ['glass'] : []);
    const settings = ext._modules.get('control')._settings;
    for (const key of ['focus', 'battery', 'media', 'osd', 'grouping', 'history', 'devices'])
        settings.set_boolean(key, parts.includes(key));
    await sleep(300);
    check('control starts', !ext._modules.errors.size && parts.every(p => part(ext, p)), JSON.stringify([...ext._modules.errors]));
    return ext;
}

export async function run() {
    const ext = await start(['osd']);
    check('placeholder', !!ext);
}
