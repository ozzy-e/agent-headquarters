import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canOpenAgent, openAgentInOrca } from '../panel/agent-focus.js'

test('openAgentInOrca never requests focus for remote, stale or untargetable agents', async () => {
  const never = () => assert.fail('should not request office.open')
  for (const agent of [
    { server: 'farm', terminalId: 'farm:terminal', workspaceId: 'farm:workspace' },
    { stale: true, terminalId: 'terminal', workspaceId: 'workspace' },
    { terminalId: null, workspaceId: 'focused' },
    { terminalId: null, workspaceId: null },
    undefined,
  ]) {
    assert.equal(canOpenAgent(agent), false)
    assert.equal(await openAgentInOrca(agent, never), false)
  }
})

test('canOpenAgent requires a workspace fallback when Orca does not support terminal.focus', async () => {
  const terminal = { terminalId: 'terminal', workspaceId: 'focused' }
  const older = { major: 1, minor: 6 }
  assert.equal(canOpenAgent(terminal, older), false)
  assert.equal(await openAgentInOrca(terminal, () => assert.fail('cannot focus this terminal'), older), false)
  assert.equal(canOpenAgent(terminal, { major: 1, minor: 7 }), true)
  assert.equal(canOpenAgent({ ...terminal, workspaceId: 'workspace' }, older), true)
})

test('openAgentInOrca uses office.open for a local terminal or real workspace', async () => {
  const calls = []
  const request = async (name, input) => {
    calls.push([name, input])
    return calls.length === 1 ? { output: { opened: true } } : { opened: false }
  }
  const terminal = { terminalId: 'terminal', workspaceId: 'focused' }
  const workspace = { terminalId: null, workspaceId: 'workspace', stale: false }
  assert.equal(canOpenAgent(terminal), true)
  assert.equal(canOpenAgent(workspace), true)
  assert.equal(await openAgentInOrca(terminal, request), true)
  assert.equal(await openAgentInOrca(workspace, request), false)
  assert.deepEqual(calls, [
    ['office.open', { terminalId: 'terminal', workspaceId: null }],
    ['office.open', { terminalId: null, workspaceId: 'workspace' }],
  ])
})
