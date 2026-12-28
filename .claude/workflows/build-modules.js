export const meta = {
  name: 'build-modules',
  description: 'Build or extend modules from docs/ROADMAP.md, each in its own worktree with an independent review. Pass a list of module names as args',
  phases: [{ title: 'Build' }, { title: 'Review' }, { title: 'Repair' }],
}

if (!Array.isArray(args) || !args.length) throw new Error('pass module names, for example: /build-modules ["dock","widgets"]')
const place = name => `Work only in the git worktree .claude/worktrees/${name} on branch module/${name}; create it from main if it is missing.`

return await pipeline(args,
  async name => {
    phase('Build')
    return { name, report: await agent(
      `${place(name)} Read AGENTS.md and the documents it names. Implement the open requirements of the module "${name}" in ` +
      'docs/ROADMAP.md. You own src/modules/' + name + '*, src/prefs/' + name + '.js, its schema and its tests, plus one line each in the two ' +
      'index files. Test it, look at its screenshots, commit on the branch. Report per requirement ID: state, evidence, limits.', { label: `build ${name}` }) }
  },
  async built => {
    phase('Review')
    return { ...built, review: await agent(
      `${place(built.name)} You did not write this module. Read the diff against main. Try to break it: lock in the middle of things, ` +
      'missing objects, 20 times on and off, broken settings, keyboard only. Run its test and one of your own. Change nothing. ' +
      `The builder claims: ${built.report}`, { label: `review ${built.name}`, schema: { type: 'object', required: ['findings'], properties: {
        findings: { type: 'array', items: { type: 'object', required: ['problem', 'proof'], properties: { problem: { type: 'string' }, proof: { type: 'string' } } } } } } }) }
  },
  async reviewed => {
    if (!reviewed.review?.findings.length) return reviewed
    phase('Repair')
    return { ...reviewed, repair: await agent(
      `${place(reviewed.name)} Fix the findings that are real, each with a check that failed before. Say which are not real and why. Commit. ` +
      `Findings: ${JSON.stringify(reviewed.review.findings)}`, { label: `repair ${reviewed.name}` }) }
  })
