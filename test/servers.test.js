import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServerReader } from '../worker/servers.js'

const row = (paneKey, state, extra = {}) => ({
  orcaSessionId: null, kind: 'terminal', agent: 'omp', state, worktreeId: `wt-${paneKey}`,
  workspace: 'Import orca agent hq', repo: 'Agent HQ', hostId: 'local', paneKey, title: `task ${paneKey}`,
  lastAssistantMessage: null, updatedAt: 1000, ...extra,
})

test('agents on paired servers become office agents, and one unreachable server is skipped', async () => {
  const calls = []
  const logs = []
  const run = async (args) => {
    calls.push(args.join(' '))
    if (args[0] === 'environment') return { environments: [{ id: 'e1', name: 'Workspace' }, { id: 'e2', name: 'Laptop' }] }
    if (args.includes('Laptop')) throw new Error('unreachable')
    return { agents: [row('p1', 'working'), row('p2', 'done'), row('p3', 'working', { agent: null })] }
  }
  const read = createServerReader(run, (line) => logs.push(line))
  const { servers, agents } = await read()

  assert.deepEqual(servers, ['Workspace', 'Laptop'])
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

test('no paired servers (or no orca command) means no extra agents', async () => {
  const read = createServerReader(async () => { throw new Error('ENOENT') })
  assert.deepEqual(await read(), { servers: [], agents: [] })
})
