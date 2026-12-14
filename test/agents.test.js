import { test } from 'node:test'
import assert from 'node:assert/strict'
import { watchAgents } from '../panel/agents.js'

const agent = (terminalId, extra = {}) => ({
  terminalId, sessionId: null, agent: 'claude', workspaceId: 'worktree',
  state: 'working', stateStartedAt: 100, title: `Task ${terminalId}`, ...extra,
})
const status = (terminalId, state, stateStartedAt, extra = {}) => ({
  terminalId, state, mainAgent: { state, stateStartedAt }, receivedAt: stateStartedAt + 50, ...extra,
})
const flush = () => new Promise(setImmediate)

function watcher(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 10_000 })
  const reads = []
  const rosters = []
  const handlers = new Map()
  const orca = {
    on(name, handler) {
      handlers.set(name, handler)
      return () => handlers.delete(name)
    },
    plugin: {
      request(name) {
        assert.equal(name, 'office.snapshot')
        return new Promise((resolve) => { reads.push(resolve) })
      },
    },
  }
  const globals = { orca, document: { hidden: false } }
  const before = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }
  const stop = watchAgents((rows) => rosters.push(rows))
  t.after(() => {
    stop()
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  return {
    handlers, reads, rosters, stop,
    tick: (ms = 250) => t.mock.timers.tick(ms),
    status: (event) => handlers.get('agent.status.changed')(event),
    refresh: () => handlers.get('workspace.changed')(),
    rows: () => rosters.at(-1),
    async answer(index, agents, servers = []) {
      assert.ok(reads[index], `snapshot ${index + 1} started`)
      reads[index]({ agents, servers })
      await flush()
    },
  }
}

test('watchAgents emits immutable status changes and reconciles the older in-flight snapshot per row', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1'), agent('t2'), agent('gone')])
  const before = watch.rows()
  for (const row of before) Object.freeze(row)
  watch.refresh()
  watch.tick()

  watch.status(status('t1', 'waiting', 200, { title: '⠋ π - 🐳 Fix login' }))
  const after = watch.rows()
  assert.equal(before[0].state, 'working')
  assert.equal(before[0].since, 100)
  assert.equal(before[0].title, 'Task t1')
  assert.notEqual(after[0], before[0])
  assert.equal(after[1], before[1])
  assert.deepEqual([after[0].state, after[0].since, after[0].title], ['waiting', 200, 'Fix login'])

  await watch.answer(1, [
    agent('t1', { branch: 'renamed' }),
    agent('t2', { state: 'done', stateStartedAt: 300 }),
    agent('new'),
  ])
  assert.deepEqual(watch.rows().map((row) => [row.terminalId, row.state, row.since]), [
    ['t1', 'waiting', 200], ['t2', 'done', 300], ['new', 'working', 100],
  ])
  assert.equal(watch.rows()[0].title, 'Fix login')
  assert.equal(watch.rows()[0].branch, 'renamed')

  watch.tick()
  await watch.answer(2, [agent('t1'), agent('t2')])
  assert.deepEqual(watch.rows().map((row) => row.state), ['waiting', 'done'])
})

test('watchAgents accepts a newer snapshot and lets authoritative absence remove a row with a live event', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1')])
  watch.refresh()
  watch.tick()
  watch.status(status('t1', 'waiting', 200))
  await watch.answer(1, [agent('t1', { state: 'blocked', stateStartedAt: 300 })])
  assert.equal(watch.rows()[0].state, 'blocked')
  watch.status(status('t1', 'working', 250, { receivedAt: 500 }))
  assert.equal(watch.rows()[0].state, 'blocked')

  watch.tick()
  watch.status(status('t1', 'done', 400))
  await watch.answer(2, [])
  assert.deepEqual(watch.rows(), [])

  watch.tick()
  await watch.answer(3, [agent('t1')])
  assert.deepEqual([watch.rows()[0].state, watch.rows()[0].since], ['working', 100])
})

test('watchAgents orders events by status timestamp then receipt and uses receipt when start time is missing', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1', { stateStartedAt: 0 })])
  assert.equal(watch.rows()[0].since, 0)

  watch.status(status('t1', 'waiting', 300))
  const seen = watch.rosters.length
  // These describe an earlier state or an earlier observation of the same state timestamp.
  watch.status(status('t1', 'done', 200, { receivedAt: 400 }))
  watch.status(status('t1', 'done', 300, { receivedAt: 325 }))
  assert.equal(watch.rosters.length, seen)
  watch.status(status('t1', 'blocked', 300, { receivedAt: 375 }))
  assert.equal(watch.rows()[0].state, 'blocked')
  watch.status({ terminalId: 't1', state: 'done', receivedAt: 450 })
  assert.deepEqual([watch.rows()[0].state, watch.rows()[0].since], ['done', 450])
})

test('watchAgents protects a live event from an in-flight snapshot without a usable status timestamp', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1', { stateStartedAt: undefined })])
  const first = watch.rows()[0]
  assert.equal(first.since, 10_250)

  watch.refresh()
  watch.tick()
  watch.status(status('t1', 'waiting', 200))
  await watch.answer(1, [agent('t1', { stateStartedAt: undefined })])
  assert.deepEqual([watch.rows()[0].state, watch.rows()[0].since], ['waiting', 200])
})

test('watchAgents keeps an in-flight event when the snapshot adds a terminal ID to its known session', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent(null, { sessionId: 's1' })])
  const selected = watch.rows()[0].key
  watch.refresh()
  watch.tick()
  watch.status(status(undefined, 'waiting', 200, { sessionId: 's1' }))
  await watch.answer(1, [agent('t1', { sessionId: 's1' })])
  assert.deepEqual(watch.rows().map((row) => [row.terminalId, row.state, row.since]), [['t1', 'waiting', 200]])

  assert.equal(watch.rows()[0].key, selected)
  watch.status(status('t1', 'blocked', 200, { receivedAt: 225 }))
  assert.equal(watch.rows()[0].state, 'waiting')
})

test('a different session in the same terminal starts fresh, even after a missing session ID', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1', { sessionId: 's1' })])
  const first = watch.rows()[0].key
  watch.status(status('t1', 'waiting', 300))
  watch.refresh()
  watch.tick()
  await watch.answer(1, [agent('t1')])
  assert.equal(watch.rows()[0].key, first)
  assert.equal(watch.rows()[0].state, 'waiting')
  watch.refresh()
  watch.tick()
  await watch.answer(2, [agent('t1', { sessionId: 's2' })])
  assert.notEqual(watch.rows()[0].key, first)
  assert.equal(watch.rows()[0].state, 'working')
})

test('a replacement session event prevents a terminal-only update from inheriting the old identity', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1', { sessionId: 's1', state: 'waiting' })])
  const originalKey = watch.rows()[0].key
  watch.refresh()
  watch.tick()
  await watch.answer(1, [agent(null, { sessionId: 's1', state: 'waiting' })])

  watch.status(status('t1', 'working', 200, { sessionId: 's2' }))
  watch.status(status('t1', 'done', 300))
  assert.equal(watch.rows()[0].state, 'waiting')
  watch.tick()
  await watch.answer(2, [agent('t1', { stateStartedAt: 200 })])
  assert.notEqual(watch.rows()[0].key, originalKey)
  assert.equal(watch.rows()[0].state, 'working')
})

test('an in-flight snapshot of the old session cannot undo a newer replacement event', async (t) => {
  const watch = watcher(t)
  const original = agent('t1', { sessionId: 's1' })
  watch.tick()
  await watch.answer(0, [original])
  const originalKey = watch.rows()[0].key
  watch.refresh()
  watch.tick()
  watch.status(status('t1', 'blocked', 300, { sessionId: 's2' }))
  await watch.answer(1, [original])
  watch.tick()
  await watch.answer(2, [agent('t1', { state: 'blocked', stateStartedAt: 300 })])
  assert.notEqual(watch.rows()[0].key, originalKey)
})

test('a live event can link IDs without restoring an omitted terminal target', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent(null, { sessionId: 's1' })])
  const selected = watch.rows()[0].key
  watch.status(status('t1', 'blocked', 300, { sessionId: 's1' }))
  watch.refresh()
  watch.tick()
  await watch.answer(1, [agent('t1')])
  assert.equal(watch.rows()[0].key, selected)
  assert.equal(watch.rows()[0].state, 'blocked')
  watch.refresh()
  watch.tick()
  await watch.answer(2, [agent(null, { sessionId: 's1' })])
  assert.equal(watch.rows()[0].key, selected)
  assert.equal(watch.rows()[0].terminalId, null)
})

test('a returning terminal triggers confirmation before becoming an Open in Orca target', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1', { sessionId: 's1' })])
  const originalKey = watch.rows()[0].key
  watch.refresh()
  watch.tick()
  await watch.answer(1, [agent(null, { sessionId: 's1' })])

  watch.status(status('t1', 'blocked', 300))
  assert.equal(watch.rows()[0].terminalId, null)
  assert.equal(watch.rows()[0].state, 'blocked')
  watch.tick()
  await watch.answer(2, [agent('t1', { sessionId: 's1' })])
  const [confirmed] = watch.rows()
  assert.deepEqual([confirmed.key, confirmed.terminalId, confirmed.state], [originalKey, 't1', 'blocked'])
})

test('a shared session cannot transfer identity by order, but exact terminals survive reordering', async (t) => {
  const watch = watcher(t)
  const shared = (terminalId) => agent(terminalId, { sessionId: 'shared', title: 'Same task' })
  watch.tick()
  await watch.answer(0, [shared(null)])
  const selected = watch.rows()[0].key
  watch.status(status(null, 'blocked', 300, { sessionId: 'shared' }))
  watch.refresh()
  watch.tick()
  await watch.answer(1, [shared('a'), shared('b')])
  const [a, b] = watch.rows()
  assert.equal(new Set([a.key, b.key, selected]).size, 3)
  assert.deepEqual([a.state, b.state], ['working', 'working'])
  watch.refresh()
  watch.tick()
  await watch.answer(2, [shared('b'), shared('a')])
  assert.deepEqual(watch.rows().map((row) => row.key), [b.key, a.key])
})

test('a Not live agent keeps its identity until a confirmed departure', async (t) => {
  const watch = watcher(t)
  const local = agent('t1', { sessionId: 's1' })
  watch.tick()
  await watch.answer(0, [local])
  const selected = watch.rows()[0].key
  watch.status(status('t1', 'blocked', 300))
  for (const [i, stale] of [true, false].entries()) {
    watch.refresh()
    watch.tick()
    await watch.answer(i + 1, [{ ...local, stale }])
    const [row] = watch.rows()
    assert.deepEqual([row.key, row.stale, row.state], [selected, stale, 'blocked'])
  }
  watch.refresh()
  watch.tick()
  await watch.answer(3, [])
  assert.deepEqual(watch.rows(), [])
  watch.refresh()
  watch.tick()
  await watch.answer(4, [local])
  assert.notEqual(watch.rows()[0].key, selected)
  assert.equal(watch.rows()[0].state, 'working')
})

test('watchAgents matches local terminal or session IDs but only refreshes unknown and ambiguous identities', async (t) => {
  const watch = watcher(t)
  const rows = [
    agent('Laptop:p1', { sessionId: 's1' }),
    agent('Laptop:p1', { server: 'Laptop', sessionId: 's1' }),
    agent('Laptop:p2', { server: 'Laptop', sessionId: 'remote' }),
    agent('t3', { sessionId: 'shared' }),
    agent('t4', { sessionId: 'shared' }),
  ]
  watch.tick()
  await watch.answer(0, rows, ['Laptop'])
  assert.equal(new Set(watch.rows().map((row) => row.key)).size, rows.length)

  watch.status(status('Laptop:p1', 'waiting', 200))
  watch.status(status(undefined, 'done', 300, { sessionId: 's1' }))
  assert.deepEqual(watch.rows().map((row) => row.state), ['done', 'working', 'working', 'working', 'working'])
  const seen = watch.rosters.length
  watch.status(status('Laptop:p2', 'blocked', 400))
  watch.status(status(undefined, 'blocked', 410, { sessionId: 'remote' }))
  watch.status(status('unknown', 'blocked', 420))
  watch.status(status(undefined, 'blocked', 430, { sessionId: 'shared' }))
  watch.status(status('Laptop:p1', 'blocked', 440, { sessionId: 'shared' }))
  assert.equal(watch.rosters.length, seen)
  watch.tick()
  assert.equal(watch.reads.length, 2)
  await watch.answer(1, [...rows, agent('unknown')], ['Laptop'])
  assert.equal(watch.rows().at(-1).state, 'working')
})

test('an unknown status keeps the last valid state until the next read', async (t) => {
  const watch = watcher(t)
  watch.tick()
  await watch.answer(0, [agent('t1')])
  watch.status(status('t1', 'unknown', 200))
  assert.equal(watch.rows()[0].state, 'working')
  watch.tick()
  await watch.answer(1, [agent('t1', { state: 'done', stateStartedAt: 300 })])
  assert.equal(watch.rows()[0].state, 'done')
})

test('watchAgents debounces bursts and queues at most one follow-up while a snapshot is pending', async (t) => {
  const watch = watcher(t)
  watch.tick(249)
  assert.equal(watch.reads.length, 0)
  watch.refresh()
  watch.tick(249)
  assert.equal(watch.reads.length, 0)
  watch.tick(1)
  assert.equal(watch.reads.length, 1)

  watch.refresh()
  watch.tick()
  watch.refresh()
  watch.tick()
  watch.status(status('unknown', 'waiting', 200))
  watch.tick()
  assert.equal(watch.reads.length, 1)
  await watch.answer(0, [agent('t1')])
  assert.equal(watch.reads.length, 2)
  await watch.answer(1, [agent('t1')])
  watch.tick()
  assert.equal(watch.reads.length, 2)

  watch.refresh()
  watch.tick()
  watch.refresh()
  watch.tick()
  const seen = watch.rosters.length
  watch.stop()
  assert.equal(watch.handlers.size, 0)
  await watch.answer(2, [agent('t1', { state: 'done', stateStartedAt: 300 })])
  watch.tick(60_000)
  assert.equal(watch.rosters.length, seen)
  assert.equal(watch.reads.length, 3)
})
