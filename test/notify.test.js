import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mockHost, mountWorker, hostError } from 'orca/testing'
import * as worker from '../worker/main.js'
import { createNotifier, quietNow, oldestWaiting } from '../worker/notify.js'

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

test('blocked-only alerts still report a waiting agent becoming blocked, without private data', async () => {
  const { office, host } = await mount({ storage: { alerts: { blockedOnly: true, private: true } } })
  await office.emit('agent.status.changed', status('p1', 'waiting'))
  await office.emit('agent.status.changed', status('p1', 'blocked'))
  const notices = host.callsOf('notifications.show')
  assert.equal(notices.length, 1)
  assert.equal(notices[0].title, 'An agent is blocked')
  assert.equal(notices[0].body, undefined)
  assert.equal(host.callsOf('workspace.list').length, 0)
})

test('quiet nights use local time, including 22:00 but not 08:00', () => {
  const muted = (hour) => quietNow({ quiet: true }, new Date(2026, 3, 1, hour))
  assert.deepEqual([21, 22, 0, 7, 8].map(muted), [false, true, true, true, false])
})

test('jump excludes stale, paired and blocked agents and prefers known start times', () => {
  const base = { state: 'waiting', terminalId: 't', stateStartedAt: 1 }
  const invalid = [{ ...base, stale: true }, { ...base, server: 'other' }, { ...base, state: 'blocked' }]
  assert.equal(oldestWaiting(invalid), undefined)
  const local = { ...base, stateStartedAt: 20 }
  assert.equal(oldestWaiting([...invalid, { ...base, stateStartedAt: null }, local]), local)
})

test('one opt-in reminder requires a fresh matching local wait and current settings', async () => {
  for (const outcome of ['same', 'resumed', 'changed', 'disabled', 'missing']) {
    let fire
    const alerts = { remind: true }
    const notices = []
    const host = { call: async (method, input) => {
      if (method === 'storage.get') return { value: input.key === 'alerts' ? alerts : true }
      if (method === 'workspace.list') return workspaces
      if (method === 'notifications.show') return notices.push(input)
      if (method === 'agents.list') return { agents: outcome === 'missing' ? [] : [{
        terminalId: 't-p1', state: outcome === 'resumed' ? 'working' : 'waiting',
        stateStartedAt: outcome === 'changed' ? 123456 : 99000,
      }] }
      assert.fail(method)
    } }
    const notify = createNotifier({ host }, () => 100000, (callback, delay) => {
      assert.equal(delay, 300000)
      fire = callback
      return {}
    })
    await notify(status('p1', 'waiting'))
    if (outcome === 'disabled') alerts.remind = false
    await fire()
    assert.equal(notices.length, outcome === 'same' ? 2 : 1, outcome)
    if (outcome === 'same') assert.match(notices[1].title, /still waiting/)
  }
})

test('a failing notification is logged, not thrown', async () => {
  const { office } = await mount({ results: { 'notifications.show': () => { throw hostError('unavailable', 'no') } } })
  await office.emit('agent.status.changed', status('p1', 'waiting'))
  assert.ok(office.logs.some((line) => line.includes('notification')))
})
