import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mockHost, mountWorker, hostError } from 'orca/testing'
import * as worker from '../worker/main.js'

// Mount the real snapshot handler without asking the developer's Orca about paired hosts.
let cliDir
const priorCliDir = process.env.ORCA_CLI_BIN_DIR
before(() => {
  cliDir = mkdtempSync(join(tmpdir(), 'hq-test-orca-'))
  writeFileSync(join(cliDir, 'orca'), '#!/bin/sh\nprintf \'%s\\n\' \'{"environments":[]}\'\n', { mode: 0o755 })
  process.env.ORCA_CLI_BIN_DIR = cliDir
})
after(() => {
  if (priorCliDir === undefined) delete process.env.ORCA_CLI_BIN_DIR
  else process.env.ORCA_CLI_BIN_DIR = priorCliDir
  if (cliDir) rmSync(cliDir, { recursive: true, force: true })
})

const agent = (terminalId, state = 'working') => ({
  terminalId, title: `task ${terminalId}`, agent: 'claude', state, stateStartedAt: 1, sessionId: null, task: null,
})

const workspaces = [
  { id: 'a', kind: 'worktree', name: 'main', project: 'Atlas', path: '/a', branch: 'main', hostId: null, status: { state: 'working', unread: false, terminalCount: 2, lastActivityAt: null } },
  { id: 'b', kind: 'worktree', name: 'fix-login', project: 'Atlas', path: '/b', branch: 'fix-login', hostId: null, status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: null } },
  { id: 'idle', kind: 'folder', name: 'notes', project: null, path: '/n', branch: null, hostId: null, status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: null } },
  { id: 'broken', kind: 'folder', name: 'broken', project: null, path: '/x', branch: null, hostId: null, status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: null } },
]

test('office.snapshot lists every live workspace, tagged, and survives one failing workspace', async () => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces, truncated: false },
      'agents.list': ({ workspaceId }) => {
        if (workspaceId === 'broken') throw hostError('unavailable', 'gone')
        return { agents: workspaceId === 'a' ? [agent('t1'), agent('t2', 'waiting')] : [agent('t3', 'done')] }
      },
    },
  })
  const office = await mountWorker(worker, { host })
  const { agents, sources } = await office.request('office.snapshot', {})
  assert.deepEqual(sources.map(({ kind, id, stale }) => [kind, id, stale]), [
    ['workspace', 'a', false], ['workspace', 'b', false], ['workspace', 'idle', false], ['workspace', 'broken', true],
  ])
  assert.ok(agents.every((a) => a.stale === false))

  assert.deepEqual(agents.map((a) => [a.terminalId, a.workspaceId, a.workspaceName, a.project, a.branch, a.state]), [
    ['t1', 'a', 'main', 'Atlas', 'main', 'working'],
    ['t2', 'a', 'main', 'Atlas', 'main', 'waiting'],
    ['t3', 'b', 'fix-login', 'Atlas', 'fix-login', 'done'],
  ])
  // Workspaces without terminals are never asked; the failing one is logged, not fatal.
  assert.deepEqual(host.callsOf('agents.list').map((p) => p.workspaceId).sort(), ['a', 'b', 'broken'])
  assert.ok(office.logs.some((line) => line.includes('broken')))
})

test('office.snapshot keeps a failed workspace last-good roster, then recovers and clears on successful empty', async () => {
  let a = [agent('t1', 'waiting')]
  let b = [agent('t2', 'working')]
  let discovered = [workspaces[0], workspaces[1]]
  const unavailable = () => { throw hostError('unavailable', 'gone') }
  const host = mockHost({
    results: {
      'workspace.list': () => discovered ? { workspaces: discovered, truncated: false } : unavailable(),
      'agents.list': ({ workspaceId }) => {
        const agents = workspaceId === 'a' ? a : b
        return agents === null ? unavailable() : { agents }
      },
    },
  })
  const office = await mountWorker(worker, { host })
  const read = () => office.request('office.snapshot', {})
  const rows = (snapshot) => snapshot.agents.map(({ terminalId, state, stale }) => [terminalId, state, stale])
  assert.deepEqual(rows(await read()), [['t1', 'waiting', false], ['t2', 'working', false]])

  a = null
  b = [agent('t2', 'done')]
  const disconnected = await read()
  assert.deepEqual(rows(disconnected), [['t1', 'waiting', true], ['t2', 'done', false]])
  assert.deepEqual(disconnected.sources.map(({ id, stale }) => [id, stale]), [['a', true], ['b', false]])

  discovered = null
  const discoveryFailed = await read()
  assert.deepEqual(rows(discoveryFailed), [['t1', 'waiting', true], ['t2', 'done', true]])
  assert.ok(discoveryFailed.sources.some((s) => s.kind === 'workspace-discovery' && s.stale))

  discovered = [workspaces[0], workspaces[1]]
  a = [agent('t1', 'working')]
  assert.deepEqual(rows(await read()), [['t1', 'working', false], ['t2', 'done', false]])
  a = []
  const empty = await read()
  assert.deepEqual(rows(empty), [['t2', 'done', false]])
  assert.deepEqual(empty.sources.map(({ id, stale }) => [id, stale]), [['a', false], ['b', false]])

  a = null
  const failedAfterEmpty = await read()
  assert.deepEqual(rows(failedAfterEmpty), [['t2', 'done', false]])
  assert.deepEqual(failedAfterEmpty.sources.map(({ id, stale }) => [id, stale]), [['a', true], ['b', false]])

  discovered = []
  assert.deepEqual(await read(), { agents: [], servers: [], sources: [] })
})

test('a truncated workspace discovery refreshes seen sources without pruning unseen cached ones', async () => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [workspaces[0], workspaces[1]], truncated: false },
      'agents.list': ({ workspaceId }) => ({ agents: [agent(workspaceId)] }),
    },
  })
  const office = await mountWorker(worker, { host })
  await office.request('office.snapshot', {})
  host.respond('workspace.list', { workspaces: [workspaces[1]], truncated: true })
  const truncated = await office.request('office.snapshot', {})
  assert.deepEqual(truncated.agents.map(({ terminalId, stale }) => [terminalId, stale]), [['a', true], ['b', false]])
  assert.ok(truncated.sources.some((s) => s.kind === 'workspace-discovery' && s.stale))
  host.respond('workspace.list', { workspaces: [workspaces[1]], truncated: false })
  const complete = await office.request('office.snapshot', {})
  assert.deepEqual(complete.agents.map(({ terminalId, stale }) => [terminalId, stale]), [['b', false]])
  assert.deepEqual(complete.sources.map(({ id, stale }) => [id, stale]), [['b', false]])
})
