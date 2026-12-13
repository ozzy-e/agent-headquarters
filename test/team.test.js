import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupAgents, elapsedState, nextAttentionAgent } from '../panel/team.js'

test('counts, roster and tour agree on live agents, oldest wait first; offline rows stay in All', () => {
  const newer = { key: 'newer', state: 'blocked', since: 500, stale: false }
  const olderRemote = { key: 'remote', state: 'waiting', since: 100, server: 'farm' }
  const sameTime = { key: 'another', state: 'blocked', since: 100 }
  const agents = [
    newer,
    { key: 'stale', state: 'waiting', since: 10, stale: true },
    { key: 'working', state: 'working', since: 20 },
    olderRemote,
    { key: 'done', state: 'done', since: 30 },
    sameTime,
  ]
  const team = groupAgents(agents)
  assert.deepEqual(team.needs, [sameTime, olderRemote, newer])
  assert.deepEqual(team.working, [agents[2]])
  assert.deepEqual(team.done, [agents[4]])
  assert.deepEqual(team.live, agents.filter((agent) => !agent.stale), 'seat in arrival order')
  assert.deepEqual(team.all, [...team.needs, agents[2], agents[4], agents[1]])
  assert.equal(agents[0], newer, 'leaves roster order alone')
  olderRemote.state = 'working'
  newer.stale = true
  assert.deepEqual(groupAgents(agents).needs, [sameTime])
  newer.stale = false
  assert.deepEqual(groupAgents(agents).needs, [sameTime, newer])
})

test('a disconnected machine cannot contribute to any live count or camera stop', () => {
  const agents = ['working', 'waiting', 'blocked', 'done'].map((state) => ({ key: state, state, stale: true }))
  const team = groupAgents(agents)
  assert.equal(team.incomplete, true)
  assert.deepEqual(team.all, agents)
  assert.deepEqual(team.live, [])
  assert.deepEqual([...team.working, ...team.needs, ...team.done], [])
  assert.equal(nextAttentionAgent(team.needs, null), undefined)
})

test('an unreachable source with no cached rows is not an all-clear', () => {
  assert.equal(groupAgents([], [{ stale: true }]).incomplete, true)
  assert.equal(groupAgents([], [{ stale: false }]).incomplete, false)
})

test('nextAttentionAgent starts at the oldest and wraps over the current queue', () => {
  const oldest = { key: 'oldest' }
  const newest = { key: 'newest' }
  const queue = [oldest, newest]
  assert.equal(nextAttentionAgent(queue, null), oldest)
  assert.equal(nextAttentionAgent(queue, 'departed'), oldest)
  assert.equal(nextAttentionAgent(queue, 'oldest'), newest)
  assert.equal(nextAttentionAgent(queue, 'newest'), oldest)
  assert.equal(nextAttentionAgent([], 'newest'), undefined)
})

test('elapsedState expresses a duration since the state started', () => {
  const hour = 60 * 60 * 1000
  const now = 50 * hour
  assert.equal(elapsedState(now - 59000, now), 'just now')
  assert.equal(elapsedState(now - 60000, now), 'for 1 min')
  assert.equal(elapsedState(now - 3 * hour, now), 'for 3 h')
  assert.equal(elapsedState(now - 48 * hour, now), 'for 2 d')
})
