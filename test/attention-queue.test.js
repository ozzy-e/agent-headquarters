import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attentionAgents, elapsedState, nextAttentionAgent } from '../panel/attention-queue.js'

test('attentionAgents returns exactly the live waiting and blocked agents, oldest first', () => {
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
  assert.deepEqual(attentionAgents(agents), [sameTime, olderRemote, newer])
  assert.equal(agents[0], newer, 'leaves roster order alone')
  olderRemote.state = 'working'
  newer.stale = true
  assert.deepEqual(attentionAgents(agents), [sameTime])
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
