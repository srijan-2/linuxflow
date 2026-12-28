export const meta = {
  name: 'baseline-audit',
  description: 'Run the whole suite on the current checkout and compare it with what docs/STATUS.md claims',
  phases: [{ title: 'Measure' }, { title: 'Compare' }],
}

phase('Measure')
const run = await agent(
  'In this repository run `tests/run-all.sh` (10 minutes or more; run it in the background and wait). Change nothing. ' +
  'Report every part with its result, the number of checks, and the log lines of anything that failed.',
  { label: 'suite', schema: { type: 'object', required: ['passed', 'checks', 'failures'], properties: {
    passed: { type: 'boolean' }, checks: { type: 'integer' }, failures: { type: 'array', items: { type: 'string' } } } } })

phase('Compare')
return await agent(
  `The suite gave: ${JSON.stringify(run)}. Read docs/STATUS.md and the code. List every feature marked "verified" whose ` +
  'evidence is missing, stale or weaker than claimed (see the evidence levels in docs/TESTING.md), and every feature in ' +
  'the code that STATUS.md does not mention. Quote file and line. Change nothing.', { label: 'claims' })
