import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mockHost, mountWorker, hostError } from 'orca/testing'
import * as worker from '../worker/main.js'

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
  const { agents } = await office.request('office.snapshot', {})

  assert.deepEqual(agents.map((a) => [a.terminalId, a.workspaceId, a.workspaceName, a.project, a.branch, a.state]), [
    ['t1', 'a', 'main', 'Atlas', 'main', 'working'],
    ['t2', 'a', 'main', 'Atlas', 'main', 'waiting'],
    ['t3', 'b', 'fix-login', 'Atlas', 'fix-login', 'done'],
  ])
  // Workspaces without terminals are never asked; the failing one is logged, not fatal.
  assert.deepEqual(host.callsOf('agents.list').map((p) => p.workspaceId).sort(), ['a', 'b', 'broken'])
  assert.ok(office.logs.some((line) => line.includes('broken')))
})
