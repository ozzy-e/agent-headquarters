import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canPreview, demoAgents } from '../panel/demo.js'
import { groupAgents, nextAttentionAgent } from '../panel/team.js'
import { openAgentInOrca } from '../panel/agent-focus.js'

test('only a confirmed empty roster permits a demo', () => {
  const [agent] = demoAgents()
  assert.equal(canPreview(groupAgents([])), true)
  assert.equal(canPreview(groupAgents([agent])), false)
  assert.equal(canPreview(groupAgents([{ ...agent, stale: true }])), false)
  assert.equal(canPreview(groupAgents([], [{ stale: true }])), false)
})

test('demo covers every status and tours the oldest request first without real focus targets', async () => {
  const team = groupAgents(demoAgents(1000000))
  assert.equal(new Set(team.all.map((a) => a.key)).size, 8)
  assert.equal(team.working.length, 4)
  assert.equal(team.done.length, 2)
  const first = nextAttentionAgent(team.needs, null)
  assert.equal(first.state, 'waiting')
  assert.equal(nextAttentionAgent(team.needs, first.key).state, 'blocked')
  for (const agent of team.all) {
    assert.equal(await openAgentInOrca(agent, () => assert.fail('unexpected worker request')), false)
  }
})
