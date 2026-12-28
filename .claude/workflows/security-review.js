export const meta = {
  name: 'spaces-security-review',
  description: 'Check the code against the rules in docs/SECURITY.md, one reviewer per area, every finding confirmed by a second one',
  phases: [{ title: 'Review' }, { title: 'Confirm' }],
}

const areas = [
  'the lock screen: lock/ and everything that is active, reachable or visible while the session is locked',
  'untrusted input: imported and damaged profiles, settings, D-Bus signals, search results, desktop files, wallpaper files',
  'running things: every Subprocess, spawn, launch, command and shortcut, and what their arguments are built from',
  'private data: clipboard, titles, notifications and file names in files, logs, exports and accessible names',
  'the user\'s settings and other extensions: what is changed, when it is put back, and what a crash in between leaves',
]
const findings = await pipeline(areas, area => {
  phase('Review')
  return agent(`Read docs/SECURITY.md. Review ${area}. Change nothing. For each finding give file, line, how it happens, and what it exposes.`, {
    label: area.split(':')[0], schema: { type: 'object', required: ['findings'], properties: { findings: { type: 'array', items: { type: 'object',
      required: ['where', 'problem', 'scenario'], properties: { where: { type: 'string' }, problem: { type: 'string' }, scenario: { type: 'string' } } } } } } })
})
const all = findings.filter(Boolean).flatMap(f => f.findings)
log(`${all.length} findings to confirm`)
return await pipeline(all, finding => {
  phase('Confirm')
  return agent(`Try to refute this finding by reading the code and, where possible, by a test in tests/harness. Change nothing. ` +
    `Answer "real" or "not real" with proof. ${JSON.stringify(finding)}`, { label: finding.where })
})
