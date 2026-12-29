// Desktop notifications for agents that start needing you, and "open in Orca" for the panel.
// Runs in the worker so a notification arrives with the panel closed. The panel's Settings switch
// is the plugin's own storage key `notify` (anything but `false` means on).

import { cleanTitle } from '../panel/title.js'
import { needsYou } from '../panel/team.js'

export const NOTIFY_KEY = 'notify'

export function quietNow(options, at) {
  const hour = new Date(at).getHours()
  return options?.quiet && (hour >= 22 || hour < 8)
}

// Unknown wait times go last; never jump to a last-known or paired agent.
export function oldestWaiting(agents) {
  const started = (a) => Number.isFinite(a.stateStartedAt) ? a.stateStartedAt : Infinity
  return agents.filter((a) => !a.stale && !a.server && a.state === 'waiting' && (a.terminalId || a.workspaceId))
    .sort((a, b) => started(a) - started(b))[0]
}
// A state older than this when we first hear of the pane is history (the worker just started), not news.
const FRESH_MS = 10000
// One pane flapping between states must not notify more than this often.
const QUIET_MS = 15000
const WORKSPACES_TTL = 30000

/** @param {import('orca/worker').OrcaWorkerApi} orca */
export function createNotifier(orca, now = Date.now, schedule = setTimeout) {
  const reminders = new Map()
  const states = new Map() // paneKey -> last state seen
  const notifiedAt = new Map() // paneKey -> when
  let workspaces = []
  let workspacesAt = -Infinity

  const workspaceName = async (id) => {
    if (!id) return null
    if (!workspaces.some((w) => w.id === id) || now() - workspacesAt > WORKSPACES_TTL) {
      try {
        ;({ workspaces } = await orca.host.call('workspace.list', {}))
        workspacesAt = now()
      } catch {}
    }
    const found = workspaces.find((w) => w.id === id)
    return found ? [found.project, found.name].filter(Boolean).join(' / ') : null
  }

  const remind = async (event, timer) => {
    const workspaceId = event.workspaceListId ?? event.workspaceId
    const { agents } = await orca.host.call('agents.list', { workspaceId }, { signal: AbortSignal.timeout(5000) })
    const current = agents.find((agent) => agent.terminalId === event.terminalId)
    if (!current || current.stale || current.state !== event.state ||
        current.stateStartedAt !== event.mainAgent.stateStartedAt) return
    const { value: options } = await orca.host.call('storage.get', { key: 'alerts' })
    if (!options?.remind || (options.blockedOnly && current.state !== 'blocked') || quietNow(options, now())) return
    const { value } = await orca.host.call('storage.get', { key: NOTIFY_KEY })
    if (value === false || reminders.get(event.paneKey) !== timer) return
    await orca.host.call('notifications.show', {
      title: current.state === 'blocked' ? 'An agent is still blocked' : 'An agent is still waiting',
      body: 'Five minutes since the first alert. Check Need you in Agent Headquarters.',
    })
  }

  return async function onStatus(event) {
    const before = states.get(event.paneKey)
    states.set(event.paneKey, event.state)
    if (before === event.state) return
    clearTimeout(reminders.get(event.paneKey))
    reminders.delete(event.paneKey)
    if (!needsYou(event.state)) return
    const startedAt = event.mainAgent?.stateStartedAt ?? event.receivedAt
    if (before === undefined && event.receivedAt - startedAt > FRESH_MS) return
    if (now() - (notifiedAt.get(event.paneKey) ?? -Infinity) < QUIET_MS) return

    const { value } = await orca.host.call('storage.get', { key: NOTIFY_KEY })
    if (value === false) return
    const { value: options } = await orca.host.call('storage.get', { key: 'alerts' })
    if (quietNow(options, now())) return
    if (options?.blockedOnly ? event.state !== 'blocked' : needsYou(before)) return
    if (states.get(event.paneKey) !== event.state) return
    notifiedAt.set(event.paneKey, now())
    const task = cleanTitle(event.title ?? '')
    const where = options?.private ? null : await workspaceName(event.workspaceListId ?? event.workspaceId)
    if (states.get(event.paneKey) !== event.state) return
    await orca.host.call('notifications.show', {
      title: event.state === 'blocked' ? 'An agent is blocked' : 'An agent needs you',
      body: options?.private ? undefined : [task, where].filter(Boolean).join(' · ') || undefined,
    })
    if (!options?.remind || !event.terminalId || !(event.workspaceListId ?? event.workspaceId) ||
        !Number.isFinite(event.mainAgent?.stateStartedAt) || states.get(event.paneKey) !== event.state) return
    const timer = schedule(async () => {
      try { await remind(event, timer) }
      catch (error) { orca.log(`reminder: ${error?.code ?? error}`) }
      finally { if (reminders.get(event.paneKey) === timer) reminders.delete(event.paneKey) }
    }, 5 * 60000)
    timer.unref?.()
    reminders.set(event.paneKey, timer)
  }
}

/** Shows the agent's terminal, else its workspace, as clicking it in Orca does. */
export async function openAgent(orca, { terminalId, workspaceId } = {}) {
  // terminal.focus is newer than the plugin's minimum Orca; without it the workspace is shown.
  if (terminalId && orca.host.has('terminal.focus')) {
    const { focused } = await orca.host.call('terminal.focus', { terminalId })
    return { opened: focused }
  }
  if (workspaceId) {
    await orca.host.call('workspace.open', { workspaceId })
    return { opened: true }
  }
  return { opened: false }
}
