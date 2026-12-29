import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDaily, duration, recap } from '../panel/daily.js'
import { groupAgents } from '../panel/team.js'

const team = (...states) => groupAgents(states.map((state, i) => ({ key: `secret-${i}`, state, title: 'secret task', since: 1 })))
const midnight = new Date(2026, 1, 14).getTime()

test('simultaneous agent time adds up, transitions count once and no identities persist', () => {
  let saved
  const storage = { getItem: () => saved, setItem: (_, value) => { saved = value } }
  const daily = createDaily(storage)
  daily.observe(team('working', 'working', 'done'), midnight)
  daily.observe(team('working', 'working', 'done'), midnight + 30000)
  daily.observe(team('waiting', 'done'), midnight + 40000)
  daily.observe(team('waiting', 'done'), midnight + 50000)
  const { today } = createDaily(storage).read(midnight + 51000)
  assert.equal(today.working, 60000)
  assert.equal(today.waiting, 10000)
  assert.equal(today.requests, 1)
  assert.equal(today.done, 1)
  assert.doesNotMatch(saved, /secret/)
  assert.match(recap(today), /1 min working/)
  assert.equal(duration(3660000), '1 h 1 min')
})

test('no credit or invented changes across stale, hidden or suspended intervals', () => {
  const daily = createDaily()
  daily.observe(team('waiting'), midnight)
  daily.observe(groupAgents([{ key: 'secret-0', state: 'waiting', stale: true }]), midnight + 1000)
  daily.observe(team('done'), midnight + 2000)
  daily.pause()
  daily.observe(team('working'), midnight + 3000)
  daily.observe(team('working'), midnight + 120000)
  assert.equal(daily.read(midnight).today.done, 0)
  assert.equal(daily.read(midnight).today.working, 0)
})

test('midnight splits elapsed time and keeps only the previous calendar day', () => {
  const daily = createDaily()
  daily.observe(team('blocked'), midnight - 10000)
  daily.read(midnight)
  daily.observe(team('blocked'), midnight + 20000)
  assert.equal(daily.read(midnight).yesterday.blocked, 10000)
  assert.equal(daily.read(midnight).today.blocked, 20000)
  assert.equal(daily.read(new Date(2026, 1, 17)).yesterday, undefined)
})
