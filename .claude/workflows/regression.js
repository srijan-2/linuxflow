export const meta = {
  name: 'regression',
  description: 'Run the suite; for each failing part find the cause, fix it, and prove it. Stops after three rounds',
  phases: [{ title: 'Run' }, { title: 'Fix' }],
}

const result = { type: 'object', required: ['failed'], properties: { failed: { type: 'array', items: { type: 'object',
  required: ['part', 'log'], properties: { part: { type: 'string' }, log: { type: 'string' } } } } } }
let previous = ''
for (let round = 1; round <= 3; round++) {
  phase('Run')
  const run = await agent('Run every part of tests/run-all.sh separately so that one failure does not hide the next. Change nothing. ' +
    'Return the parts that failed with the log lines that matter.', { label: `round ${round}`, schema: result })
  if (!run?.failed.length) return `all passed in round ${round}`
  const now = JSON.stringify(run.failed.map(f => f.part).sort())
  if (now === previous) return { stuck: run.failed }
  previous = now
  phase('Fix')
  for (const failure of run.failed) // one at a time: they may share a cause
    await agent(`Find the root cause of this failure and fix it in the code, not in the test, unless the test is wrong. Say which. ` +
      `Prove it with that part of the suite. Commit. ${JSON.stringify(failure)}`, { label: failure.part })
}
return 'still failing after three rounds; see docs/STATUS.md'
