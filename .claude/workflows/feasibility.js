export const meta = {
  name: 'feasibility',
  description: 'Find out by experiment whether GNOME Shell 46 allows something. Pass the question as args',
  phases: [{ title: 'Investigate' }, { title: 'Challenge' }],
}

if (!args) throw new Error('pass the question, for example: /feasibility "Can a window be hidden without minimising it?"')
const rules = 'Read AGENTS.md and docs/TESTING.md first. Experiments run only through tests/harness/run.sh, scripts go to a temporary directory. Change nothing in the repository.'

phase('Investigate')
const answers = await parallel([
  () => agent(`${rules} Question: ${args}. Answer from the source of the installed Shell and its GIR files. Name file and line.`, { label: 'source' }),
  () => agent(`${rules} Question: ${args}. Answer by experiment in the harness. Give the script, the output and what it does not prove.`, { label: 'experiment' }),
])

phase('Challenge')
return await agent(
  `${rules} Question: ${args}. Two answers: ${JSON.stringify(answers)}. Find where they contradict each other or claim more ` +
  'than they show, repeat the decisive experiment yourself, then write one entry for docs/DECISIONS.md: what works, how, limits, cost.',
  { label: 'verdict' })
