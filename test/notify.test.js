import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mockHost, mountWorker, hostError } from 'orca/testing'
import * as worker from '../worker/main.js'

const status = (paneKey, state, extra = {}) => ({
  workspaceId: 'w1', workspaceListId: 'w1', paneKey, terminalId: `t-${paneKey}`, title: '⠋ π - Fix login',
  state, receivedAt: 100000, mainAgent: { state, stateStartedAt: 99000 }, ...extra,
})
const workspaces = { workspaces: [{ id: 'w1', kind: 'worktree', name: 'fix-login', project: 'Atlas', path: '/a', branch: 'fix-login', hostId: null, status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: null } }], truncated: false }
const mount = (options = {}) => {
  const host = mockHost({ results: { 'workspace.list': workspaces, ...options.results }, storage: options.storage })
  return mountWorker(worker, { host }).then((office) => ({ office, host }))
}

test('an agent that starts needing you notifies once, with its task and workspace', async () => {
  const { office, host } = await mount()
  await office.emit('agent.status.changed', status('p1', 'working'))
  await office.emit('agent.status.changed', status('p1', 'waiting'))
  await office.emit('agent.status.changed', status('p1', 'blocked')) // still needs you: no second one
  assert.deepEqual(host.callsOf('notifications.show'), [{ title: 'An agent needs you', body: 'Fix login · Atlas / fix-login' }])
  assert.deepEqual(office.refusals, [])
})

test('no notification for working or done, for history, or when the switch is off', async () => {
  const { office, host } = await mount()
  await office.emit('agent.status.changed', status('p1', 'done'))
  // First heard of while already waiting for a long time: the worker just started, not news.
  await office.emit('agent.status.changed', status('p2', 'waiting', { mainAgent: { state: 'waiting', stateStartedAt: 1000 } }))
  assert.equal(host.callsOf('notifications.show').length, 0)

  const off = await mount({ storage: { notify: false } })
  await off.office.emit('agent.status.changed', status('p3', 'waiting'))
  assert.equal(off.host.callsOf('notifications.show').length, 0)
})

test('office.open shows the terminal, else the workspace, and says when there is neither', async () => {
  const { office, host } = await mount({ results: { 'terminal.focus': { focused: true }, 'workspace.open': { opened: true } } })
  assert.deepEqual(await office.request('office.open', { terminalId: 't1', workspaceId: 'w1' }), { opened: true })
  assert.deepEqual(host.callsOf('terminal.focus'), [{ terminalId: 't1' }])
  assert.deepEqual(await office.request('office.open', { terminalId: null, workspaceId: 'w1' }), { opened: true })
  assert.deepEqual(host.callsOf('workspace.open'), [{ workspaceId: 'w1' }])
  assert.deepEqual(await office.request('office.open', {}), { opened: false })
  assert.deepEqual(office.refusals, [])
})

test('a failing notification is logged, not thrown', async () => {
  const { office } = await mount({ results: { 'notifications.show': () => { throw hostError('unavailable', 'no') } } })
  await office.emit('agent.status.changed', status('p1', 'waiting'))
  assert.ok(office.logs.some((line) => line.includes('notification')))
})
