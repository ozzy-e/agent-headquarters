import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServerReader } from '../worker/servers.js'

const row = (paneKey, state, extra = {}) => ({
  orcaSessionId: null, kind: 'terminal', agent: 'omp', state, worktreeId: `wt-${paneKey}`,
  workspace: 'Import orca agent hq', repo: 'Agent HQ', hostId: 'local', paneKey, title: `task ${paneKey}`,
  lastAssistantMessage: null, updatedAt: 1000, ...extra,
})

test('paired servers namespace agent rows and report an unreachable host even without cached rows', async () => {
  const calls = []
  const logs = []
  const run = async (args) => {
    calls.push(args.join(' '))
    if (args[0] === 'environment') return { environments: [{ id: 'e1', name: 'Workspace' }, { id: 'e2', name: 'Laptop' }] }
    if (args.includes('Laptop')) throw new Error('unreachable')
    return { agents: [row('p1', 'working'), row('p2', 'done'), row('p3', 'working', { agent: null })] }
  }
  const read = createServerReader(run, (line) => logs.push(line))
  const { servers, agents, sources } = await read()

  assert.deepEqual(servers, ['Workspace', 'Laptop'])
  assert.ok(Number.isFinite(sources[0].updatedAt))
  assert.deepEqual(sources, [
    { kind: 'server', id: 'Workspace', label: 'Workspace', stale: false, updatedAt: sources[0].updatedAt },
    { kind: 'server', id: 'Laptop', label: 'Laptop', stale: true },
  ])
  assert.ok(agents.every((a) => a.stale === false))
  // Rows without an agent (plain terminals) are not people; keys are namespaced by server.
  assert.deepEqual(agents.map((a) => [a.terminalId, a.agent, a.state, a.project, a.workspaceName, a.stateStartedAt]), [
    ['Workspace:p1', 'omp', 'working', 'Agent HQ', 'Import orca agent hq', 1000],
    ['Workspace:p2', 'omp', 'done', 'Agent HQ', 'Import orca agent hq', 1000],
  ])
  assert.ok(logs.some((line) => line.includes('Laptop')))

  // The server list is remembered between snapshots; agents are read every time.
  await read()
  assert.equal(calls.filter((c) => c.startsWith('environment')).length, 1)
  assert.equal(calls.filter((c) => c.startsWith('agent list')).length, 4)
})

test('paired host discovery distinguishes a successful empty list from failure', async () => {
  const noServers = createServerReader(async () => ({ environments: [] }))
  assert.deepEqual(await noServers(), { servers: [], agents: [], sources: [] })
  const failure = createServerReader(async () => { throw new Error('ENOENT') })
  assert.deepEqual(await failure(), { servers: [], agents: [], sources: [
    { kind: 'server-discovery', id: 'paired', label: 'Paired host discovery', stale: true },
  ] })
})

test('paired host disconnect and discovery failure keep last-good rows until recovery or authoritative empty', async (t) => {
  let now = 0
  t.mock.method(Date, 'now', () => now)
  let environments = [{ name: 'A' }, { name: 'B' }]
  let a = [row('p1', 'waiting')]
  let b = [row('p2', 'working')]
  const read = createServerReader(async ([command, , , server]) => {
    if (command === 'environment') {
      if (!environments) throw new Error('offline')
      return { environments }
    }
    const agents = server === 'A' ? a : b
    if (agents === null) throw new Error('unreachable')
    return { agents }
  })
  const rows = (snapshot) => snapshot.agents.map(({ terminalId, state, stale }) => [terminalId, state, stale])
  assert.deepEqual(rows(await read()), [['A:p1', 'waiting', false], ['B:p2', 'working', false]])

  a = [row('p1', 'unknown')]
  b = [row('p2', 'blocked', { updatedAt: null })]
  const malformed = await read()
  assert.deepEqual(rows(malformed), [['A:p1', 'waiting', true], ['B:p2', 'blocked', false]])
  assert.equal(malformed.agents[1].stateStartedAt, null)

  a = null
  b = [row('p2', 'done')]
  const disconnected = await read()
  assert.deepEqual(rows(disconnected), [['A:p1', 'waiting', true], ['B:p2', 'done', false]])
  assert.deepEqual(disconnected.sources.map(({ id, stale }) => [id, stale]), [['A', true], ['B', false]])
  a = [row('p1', 'working')]
  assert.deepEqual(rows(await read()), [['A:p1', 'working', false], ['B:p2', 'done', false]])

  a = []
  const empty = await read()
  assert.deepEqual(rows(empty), [['B:p2', 'done', false]])
  assert.deepEqual(empty.sources.map(({ id, stale }) => [id, stale]), [['A', false], ['B', false]])

  now = 60001
  environments = null
  const discoveryFailed = await read()
  assert.deepEqual(discoveryFailed.servers, ['A', 'B'])
  assert.deepEqual(rows(discoveryFailed), [['B:p2', 'done', true]])
  assert.deepEqual(discoveryFailed.sources.map(({ kind, id, stale }) => [kind, id, stale]), [
    ['server', 'A', true], ['server', 'B', true], ['server-discovery', 'paired', true],
  ])

  // Retry immediately rather than treating the discovery error as a successful cached list.
  environments = [{ name: 'B' }]
  const recovered = await read()
  assert.deepEqual(recovered.servers, ['B'])
  assert.deepEqual(rows(recovered), [['B:p2', 'done', false]])
  assert.deepEqual(recovered.sources.map(({ id, stale }) => [id, stale]), [['B', false]])
  now += 60001
  environments = []
  assert.deepEqual(await read(), { servers: [], agents: [], sources: [] })
})
