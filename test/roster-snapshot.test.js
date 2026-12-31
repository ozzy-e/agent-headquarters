import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRosterReader } from '../panel/roster-snapshot.js'

const agent = (terminalId, workspaceId, extra = {}) => ({
  terminalId, workspaceId, agent: 'claude', title: `task ${terminalId}`, state: 'waiting', ...extra,
})
const workspace = (id, stale) => ({ kind: 'workspace', id, label: id, stale })
const localDiscovery = { kind: 'workspace-discovery', id: 'local', label: 'Local workspace discovery', stale: true }
const server = { kind: 'server', id: 'Lab', label: 'Lab', stale: false }
const where = (workspaceId) => ({ workspaceId, displayName: workspaceId, branch: 'main' })
const rows = (roster) => roster.rows.map(({ terminalId, workspaceId, stale }) => [terminalId, workspaceId, stale])

import { tagText } from '../panel/tags.js'

test('office tags distinguish projects with identical worktree and agent names', async () => {
  const hq = fixture()
  const agents = ['Billing', 'Store'].map((project) => agent(project, project, { project, workspaceName: 'fix-login' }))
  hq.snapshot({ agents, servers: [], sources: [] })
  const { rows } = await hq.read()
  for (const row of rows) {
    assert.equal(row.workspace, `${row.terminalId} / fix-login`)
    assert.deepEqual(tagText(row, 'agent'), [row.label, row.terminalId])
    assert.deepEqual(tagText(row, 'project'), [row.terminalId, row.label])
    assert.deepEqual(tagText(row, 'task'), [row.title, `${row.terminalId} · ${row.label}`])
  }
  assert.equal(rows.length, 2)
  assert.deepEqual(tagText({ label: 'Codex', workspace: 'Mobile' }, 'agent'), ['Codex', 'Mobile'])
  assert.deepEqual(tagText({ label: 'Codex' }, 'agent'), ['Codex', ''])
})

function fixture() {
  let snapshot
  let contexts = []
  let focusedAgents
  const calls = []
  return {
    calls,
    snapshot: (answer) => { snapshot = answer },
    focus: (before, agents, after = before) => {
      contexts = [before, after]
      focusedAgents = agents
    },
    read: createRosterReader({
      plugin: { request: async () => {
        if (snapshot instanceof Error) throw snapshot
        return snapshot
      } },
      host: { call: async (method) => {
        calls.push(method)
        if (method === 'workspace.readContext') {
          const context = contexts.shift()
          if (context instanceof Error) throw context
          return context
        }
        if (focusedAgents instanceof Error) throw focusedAgents
        return { agents: focusedAgents }
      } },
    }),
  }
}

const partial = {
  agents: [agent('a1', 'A', { stale: true }), agent('b1', 'B', { stale: true }), agent('Lab:r1', 'Lab:R', { server: 'Lab' })],
  servers: ['Lab'],
  sources: [workspace('A', true), workspace('B', true), localDiscovery, server],
}

test('focused fallback refreshes or clears only the reliably identified stale workspace after local discovery fails', async () => {
  const hq = fixture()
  hq.snapshot(partial)
  hq.focus(where('A'), [agent('a2')])
  let roster = await hq.read()
  assert.deepEqual(hq.calls, ['workspace.readContext', 'agents.list', 'workspace.readContext'])
  assert.deepEqual(rows(roster), [['b1', 'B', true], ['Lab:r1', 'Lab:R', false], ['a2', 'A', false]])
  assert.deepEqual(roster.sources.slice(0, 4), [workspace('A', false), workspace('B', true), localDiscovery, server])
  assert.ok(roster.sources.some((s) => s.kind === 'focused' && !s.stale))
  assert.equal(roster.servers, true)

  hq.focus(where('A'), [])
  roster = await hq.read()
  assert.deepEqual(rows(roster), [['b1', 'B', true], ['Lab:r1', 'Lab:R', false]])
  assert.ok(roster.sources.includes(localDiscovery))

  hq.snapshot({ agents: [agent('a3', 'A')], servers: [], sources: [workspace('A', false)] })
  const callCount = hq.calls.length
  roster = await hq.read()
  assert.deepEqual(rows(roster), [['a3', 'A', false]])
  assert.deepEqual(roster.sources, [workspace('A', false)])
  assert.equal(hq.calls.length, callCount)
})

test('focused fallback is not an authoritative empty when focus changes, cannot be identified, or agent listing fails', async () => {
  const hq = fixture()
  hq.snapshot(partial)
  for (const [before, agents, after] of [
    [where('A'), [], where('B')],
    [{ displayName: 'A', branch: 'main' }, []],
    [where('A'), [], new Error('context unavailable')],
    [where('A'), new Error('list failed')],
  ]) {
    hq.focus(before, agents, after)
    const roster = await hq.read()
    assert.deepEqual(rows(roster), [['a1', 'A', true], ['b1', 'B', true], ['Lab:r1', 'Lab:R', false]])
    assert.ok(roster.sources.some((s) => s.kind === 'focused' && s.stale))
  }
})

test('whole snapshot failure preserves previous rows and scopes; wrapped legacy snapshots remain supported', async () => {
  const hq = fixture()
  hq.snapshot({ output: { agents: partial.agents.map((a) => ({ ...a, stale: undefined })), servers: ['Lab'] } })
  assert.deepEqual(rows(await hq.read()), [['a1', 'A', false], ['b1', 'B', false], ['Lab:r1', 'Lab:R', false]])
  hq.snapshot(new Error('worker unavailable'))
  hq.focus(where('A'), [])
  const roster = await hq.read()
  assert.deepEqual(rows(roster), [['b1', 'B', true], ['Lab:r1', 'Lab:R', true]])
  assert.equal(roster.servers, true)
  assert.ok(roster.sources.some((s) => s.kind === 'snapshot' && s.stale))
  assert.ok(roster.sources.some((s) => s.kind === 'focused' && !s.stale))
})

test('legacy focused hosts without a context still show nonempty agent reads without clearing known workspace rows', async () => {
  const hq = fixture()
  hq.snapshot(partial)
  hq.focus(new Error('context unavailable'), [agent('solo')])
  assert.deepEqual(rows(await hq.read()), [['a1', 'A', true], ['b1', 'B', true], ['Lab:r1', 'Lab:R', false], ['solo', 'focused', false]])
  hq.focus(new Error('context unavailable'), [])
  assert.deepEqual(rows(await hq.read()), [['a1', 'A', true], ['b1', 'B', true], ['Lab:r1', 'Lab:R', false], ['solo', 'focused', true]])
})

test('a fresh worker read during partial discovery supersedes the focused cache for that workspace', async () => {
  const hq = fixture()
  hq.snapshot(partial)
  hq.focus(where('A'), [agent('focused-a')])
  assert.ok((await hq.read()).rows.some((a) => a.terminalId === 'focused-a'))

  const workerA = agent('worker-a', 'A')
  hq.snapshot({ ...partial, agents: [workerA, ...partial.agents.slice(1)], sources: [workspace('A', false), ...partial.sources.slice(1)] })
  hq.focus(where('B'), [])
  assert.deepEqual(rows(await hq.read()), [['worker-a', 'A', false], ['Lab:r1', 'Lab:R', false]])

  hq.snapshot({ ...partial, agents: [{ ...workerA, stale: true }, ...partial.agents.slice(1)] })
  hq.focus(where('B'), [])
  assert.deepEqual(rows(await hq.read()), [['worker-a', 'A', true], ['Lab:r1', 'Lab:R', false]])
})
