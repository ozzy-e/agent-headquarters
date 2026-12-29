import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import activate from '../worker/main.js'
import { openOffice } from '../worker/open-office.js'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8'))
const devKey = 'local.agent-headquarters'
const managedKey = 'catalog-publisher.agent-headquarters'
const hash = 'a'.repeat(64)
const moduleUrl = (...path) => pathToFileURL(join(process.cwd(), ...path, 'worker', 'open-office.js'))
const managedUrl = moduleUrl('Example Orca Profile', 'plugins', managedKey, hash)
const devUrl = moduleUrl('Dev Checkout')
const listArgs = ['plugin', 'list', '--environment', 'local']
const openArgs = (key) => ['plugin', 'open', key, '--panel', 'office', '--environment', 'local']
const managed = (pluginKey = managedKey) => ({
  pluginKey, isDev: false, source: { contentHash: hash }, panels: [{ id: 'other' }, { id: 'office' }],
})
const dev = { pluginKey: devKey, isDev: true, repository: manifest.repository, panels: [{ id: 'office' }] }

function mockCli(plugins, { listError, openError } = {}) {
  const calls = []
  const run = async (args, signal) => {
    calls.push({ args, signal })
    if (args[1] === 'list') {
      if (listError) throw listError
      return { plugins }
    }
    if (openError) throw openError
  }
  return { run, calls }
}

test('office.openPanel registers the workspace command declared for the palette and shortcuts', () => {
  assert.deepEqual(manifest.contributes.commands, [{
    id: 'office.openPanel', title: 'Open Agent Headquarters', when: 'workspace',
  }, {
    id: 'office.openWaiting', title: 'Open Oldest Waiting Local Agent', when: 'workspace',
  }])
  const registered = new Map()
  activate({
    commands: { register: (id, handler) => registered.set(id, handler) },
    panels: { handle() {} },
    events: { on() {} },
  })
  for (const { id } of manifest.contributes.commands) assert.equal(typeof registered.get(id), 'function')
})

test('openWaiting reads the current local roster and focuses the oldest waiting terminal', async () => {
  const registered = new Map()
  const calls = []
  activate({
    commands: { register: (id, handler) => registered.set(id, handler) },
    panels: { handle() {} }, events: { on() {} },
    host: {
      has: () => true,
      async call(method, input) {
        if (method === 'workspace.list') return { workspaces: [{ id: 'a' }, { id: 'b' }] }
        if (method === 'agents.list') return { agents: [
          { terminalId: 'blocked', state: 'blocked', stateStartedAt: 1 },
          { terminalId: input.workspaceId, state: 'waiting', stateStartedAt: input.workspaceId === 'b' ? 10 : 20 },
        ] }
        calls.push([method, input])
        return { focused: true }
      },
    },
  })
  await registered.get('office.openWaiting')({}, {})
  assert.deepEqual(calls, [['terminal.focus', { terminalId: 'b' }]])
})

test('openOffice selects the exact managed office tab instead of the first panel or another copy', async () => {
  const { run, calls } = mockCli([dev, managed('other-publisher.agent-headquarters'), managed()])
  const signal = new AbortController().signal
  await openOffice(signal, run, managedUrl)
  assert.deepEqual(calls, [{ args: listArgs, signal }, { args: openArgs(managedKey), signal }])
})

test('openOffice selects the local dev copy even when a managed copy is listed first', async () => {
  const { run, calls } = mockCli([managed(), dev])
  await openOffice(undefined, run, devUrl)
  assert.deepEqual(calls.map(({ args }) => args), [listArgs, openArgs(devKey)])
})

test('openOffice refuses missing, ambiguous, shadowed or mismatched identities and missing panels', async () => {
  const cases = [
    [managedUrl, [managed('other-publisher.agent-headquarters'), dev]],
    [managedUrl, [managed(), managed()]],
    [managedUrl, [{ ...dev, pluginKey: managedKey }]],
    [managedUrl, [{ ...managed(), source: { contentHash: 'b'.repeat(64) } }]],
    [managedUrl, [{ ...managed(), panels: [{ id: 'other' }] }]],
    [devUrl, [managed(devKey)]],
    [devUrl, [{ ...dev, repository: 'https://example.com/another-plugin' }]],
    [devUrl, undefined],
  ]
  for (const [url, plugins] of cases) {
    const { run, calls } = mockCli(plugins)
    await assert.rejects(openOffice(undefined, run, url), /local Orca plugin list could not verify this copy/)
    assert.deepEqual(calls.map(({ args }) => args), [listArgs])
  }
})

test('openOffice reports CLI errors and never opens a fallback panel', async () => {
  const failedList = mockCli([], { listError: new Error('CLI unavailable') })
  await assert.rejects(openOffice(undefined, failedList.run, devUrl), /Could not open Agent Headquarters: CLI unavailable/)
  assert.deepEqual(failedList.calls.map(({ args }) => args), [listArgs])

  const failedOpen = mockCli([dev], { openError: new Error('no workspace') })
  await assert.rejects(openOffice(undefined, failedOpen.run, devUrl), /Could not open Agent Headquarters: no workspace/)
  assert.deepEqual(failedOpen.calls.map(({ args }) => args), [listArgs, openArgs(devKey)])
})

test('openOffice does not select a tab if the command is cancelled during lookup', async () => {
  const { run, calls } = mockCli([dev])
  const controller = new AbortController()
  await assert.rejects(openOffice(controller.signal, (args, signal) => {
    controller.abort()
    return run(args, signal)
  }, devUrl), /aborted/)
  assert.deepEqual(calls.map(({ args }) => args), [listArgs])
})
