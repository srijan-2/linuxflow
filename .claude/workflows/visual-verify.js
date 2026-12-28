export const meta = {
  name: 'visual-verify',
  description: 'Look at every screen and animation of the given modules (args, default all) and judge them against docs/DESIGN.md',
  phases: [{ title: 'Capture' }, { title: 'Judge' }],
}

phase('Capture')
const pictures = await agent(
  `Run tests/run-all.sh for ${args ? JSON.stringify(args) : 'every test in tests/modules'}. Then list every picture in tests/out/ written by ` +
  'these runs, with the module it belongs to and what it shows. Change nothing.',
  { label: 'capture', schema: { type: 'object', required: ['pictures'], properties: { pictures: { type: 'array', items: { type: 'object',
    required: ['path', 'module', 'shows'], properties: { path: { type: 'string' }, module: { type: 'string' }, shows: { type: 'string' } } } } } } })

phase('Judge')
const modules = [...new Set(pictures.pictures.map(p => p.module))]
return await pipeline(modules, name => agent(
  'Read docs/DESIGN.md. Open each picture with the Read tool and compare: alignment, spacing, clipping, contrast, corner radii, focus and ' +
  'hover states, text overflow, leftovers of the GNOME theme. In contact sheets follow the movement: jumps, wrong origin, flashes. ' +
  'Report only what you can point at in a picture. Change nothing. Pictures: ' +
  JSON.stringify(pictures.pictures.filter(p => p.module === name)), { label: `judge ${name}` }))
