export const meta = {
  name: 'release-readiness',
  description: 'Decide whether the current checkout can be handed to the user, with proof for every statement',
  phases: [{ title: 'Check' }, { title: 'Verdict' }],
}

phase('Check')
const checks = await parallel([
  () => agent('Build with ./package.sh into a temporary directory. Check that both zips contain every imported file, no tests, no leftovers, and valid metadata and schemas. Change nothing.', { label: 'package' }),
  () => agent('Run `tests/run-all.sh install` and read install.sh and uninstall.sh. Does updating from v0.1.0 keep all data and settings? Does uninstalling restore GNOME settings with and without a running Shell? Change nothing.', { label: 'install' }),
  () => agent('Compare README.md, docs/STATUS.md and docs/checklist.md with the code. List every wrong, missing or exaggerated statement. Change nothing.', { label: 'documents' }),
  () => agent('Run the whole tests/run-all.sh once. Report parts, checks and failures. Change nothing.', { label: 'suite' }),
])

phase('Verdict')
return await agent('Give a verdict: ready, ready with limits, or not ready. Only blockers and limits with their proof, nothing else. ' + JSON.stringify(checks), { label: 'verdict' })
