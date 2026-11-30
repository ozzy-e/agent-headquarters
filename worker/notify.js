// Desktop notifications for agents that start needing you, and "open in Orca" for the panel.
// Runs in the worker so a notification arrives with the panel closed. The panel's Settings switch
// is the plugin's own storage key `notify` (anything but `false` means on).

import { cleanTitle } from '../panel/title.js'

export const NOTIFY_KEY = 'notify'
const NEEDS_YOU = new Set(['waiting', 'blocked'])
// A state older than this when we first hear of the pane is history (the worker just started), not news.
const FRESH_MS = 10000
// One pane flapping between states must not notify more than this often.
const QUIET_MS = 15000
const WORKSPACES_TTL = 30000

/** @param {import('orca/worker').OrcaWorkerApi} orca */
export function createNotifier(orca, now = Date.now) {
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

  return async function onStatus(event) {
    const before = states.get(event.paneKey)
    states.set(event.paneKey, event.state)
    if (!NEEDS_YOU.has(event.state) || NEEDS_YOU.has(before)) return
    const startedAt = event.mainAgent?.stateStartedAt ?? event.receivedAt
    if (before === undefined && event.receivedAt - startedAt > FRESH_MS) return
    if (now() - (notifiedAt.get(event.paneKey) ?? -Infinity) < QUIET_MS) return

    const { value } = await orca.host.call('storage.get', { key: NOTIFY_KEY })
    if (value === false) return
    notifiedAt.set(event.paneKey, now())
    const task = cleanTitle(event.title ?? '')
    const where = await workspaceName(event.workspaceListId ?? event.workspaceId)
    await orca.host.call('notifications.show', {
      title: event.state === 'blocked' ? 'An agent is blocked' : 'An agent needs you',
      body: [task, where].filter(Boolean).join(' · ') || undefined,
    })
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
