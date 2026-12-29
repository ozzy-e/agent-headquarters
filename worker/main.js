// Reads every agent on this Orca host for the HQ panel. A panel can only list the agents of the
// focused workspace; a worker can list every workspace and ask each one for its agents. Agents on
// Orca servers this desktop is paired with are read through the `orca` command (servers.js).

import { createServerReader } from './servers.js'
import { createNotifier, oldestWaiting, openAgent } from './notify.js'
import { createSourceRoster } from './source-roster.js'
import { openOffice } from './open-office.js'

// One slow workspace must not hold up the whole roster, and a host with many workspaces should
// not get every request at once.
const WORKSPACE_TIMEOUT = 5000
const CONCURRENCY = 6

/** @param {import('orca/worker').OrcaWorkerApi} orca */
export default function activate(orca) {
  const readServers = createServerReader(undefined, (line) => orca.log(line))
  const readLocal = createLocalReader(orca)
  orca.panels.handle('office.snapshot', async (_input, context) => {
    const signal = context?.signal
    const [local, remote] = await Promise.all([readLocal(signal), readServers(signal)])
    return {
      agents: [...local.agents, ...remote.agents],
      servers: remote.servers, // Paired servers send no events, so the panel polls while there are any.
      sources: [...local.sources, ...remote.sources],
    }
  })
  orca.panels.handle('office.open', (input) => openAgent(orca, input ?? {}))
  orca.commands.register('office.openPanel', (_args, context) => openOffice(context.signal))
  orca.commands.register('office.openWaiting', async (_args, context) => {
    // Independent read: a command must not race the panel’s last-known roster cache.
    const local = await createLocalReader(orca)(context.signal)
    context.signal?.throwIfAborted()
    const agent = oldestWaiting(local.agents)
    if (agent) await openAgent(orca, agent)
    else await openOffice(context.signal)
  })
  const notify = createNotifier(orca)
  orca.events.on('agent.status.changed', (event) =>
    notify(event).catch((error) => orca.log(`notification: ${error?.code ?? error}`)),
  )
}

function createLocalReader(orca) {
  const update = createSourceRoster('workspace')
  const result = (reads, complete) => {
    const roster = update(reads, complete)
    if (!complete) roster.sources.push({ kind: 'workspace-discovery', id: 'local', label: 'Local workspace discovery', stale: true })
    return roster
  }
  return async function readLocal(signal) {
    let workspaces, truncated
    try {
      ;({ workspaces, truncated } = await orca.host.call('workspace.list', { includeStatus: true }, { signal }))
      if (!Array.isArray(workspaces)) throw new Error('missing workspaces')
    } catch (error) {
      signal?.throwIfAborted()
      orca.log(`workspace.list: ${error?.code ?? error}`)
      return result([], false)
    }
    const perWorkspace = new Array(workspaces.length)
    let next = 0
    const readNext = async () => {
      while (next < workspaces.length && !signal?.aborted) {
        const index = next++
        const workspace = workspaces[index]
        // Older hosts omit status. Only an explicit terminal count of zero rules out agents.
        const agents = workspace.status?.terminalCount === 0 ? [] : await readWorkspace(orca, workspace, signal)
        perWorkspace[index] = { id: workspace.id, label: [workspace.project, workspace.name].filter(Boolean).join(' / '), agents }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, workspaces.length) }, readNext))
    signal?.throwIfAborted()
    return result(perWorkspace, !truncated)
  }
}

async function readWorkspace(orca, workspace, signal) {
  const timeout = AbortSignal.timeout(WORKSPACE_TIMEOUT)
  try {
    const { agents } = await orca.host.call(
      'agents.list',
      { workspaceId: workspace.id },
      { signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
    )
    return agents.map((agent) => ({
      ...agent,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      project: workspace.project ?? null,
      branch: workspace.branch,
    }))
  } catch (error) {
    orca.log(`agents.list ${workspace.name}: ${error?.code ?? error}`)
    return null
  }
}
