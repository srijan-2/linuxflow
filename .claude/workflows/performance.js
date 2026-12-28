export const meta = {
  name: 'performance',
  description: 'Measure idle cost, memory growth and frame cost per module, find the worst, improve it, measure again',
  phases: [{ title: 'Measure' }, { title: 'Improve' }],
}

const measure = 'Run `tests/run-all.sh perf` alone on this machine, three times. Return the median of every number. Change nothing.'
const numbers = { type: 'object', required: ['values'], properties: { values: { type: 'array', items: { type: 'object',
  required: ['name', 'value', 'unit', 'budget'], properties: { name: { type: 'string' }, value: { type: 'number' }, unit: { type: 'string' }, budget: { type: 'number' } } } } } }

phase('Measure')
const before = await agent(measure, { label: 'before', schema: numbers })
const over = before.values.filter(v => v.value > v.budget)
if (!over.length) return { before, note: 'everything is inside its budget' }

phase('Improve')
for (const v of over)
  await agent(`${v.name} takes ${v.value} ${v.unit}, the budget is ${v.budget}. Profile it, find the cause and fix it without dropping the ` +
    'feature or changing the budget. Commit.', { label: v.name })
return { before, after: await agent(measure, { label: 'after', schema: numbers }) }
