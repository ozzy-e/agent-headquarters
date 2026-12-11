import { cleanTitle } from './title.js'
import { createRosterReader } from './roster-snapshot.js'

// Live roster of every agent on this Orca host and the Orca servers it is paired with, normalized
// for the office.
//
// watchAgents(onChange) calls onChange(agents, sources) and returns a function that stops
// watching. Consumers can omit `sources` (the health of each roster source, even empty ones).
// Agents carry a stable `key` and boolean `stale` (last-known rather than live).
// Re-read even without events in case the host never reports an agent's exit. Paired servers
// send no events, and degraded sources also need a prompt retry.
const RESYNC_EVERY = 60000
const SERVER_POLL = 10000

export function watchAgents(onChange) {
  const readAll = createRosterReader(orca)
  /** @type {Map<string, import('./roster-snapshot.js').RosterAgent>} */
  let byKey = new Map()
  let timer = 0
  let stopped = false
  let loading = Promise.resolve()
  let inFlight = false
  let loadedAt = 0
  let servers = false
  let sources = []

  const emit = () => onChange([...byKey.values()], sources)

  const load = async () => {
    if (stopped) return
    inFlight = true
    try {
      const roster = await readAll()
      if (stopped) return
      byKey = new Map(roster.rows.map((row) => [row.key, row]))
      servers = roster.servers
      sources = roster.sources
      loadedAt = Date.now()
      emit()
    } catch (error) {
      console.warn(`[hq] roster unavailable (${error?.code ?? error})`)
    } finally {
      inFlight = false
    }
  }
  const refresh = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      loading = loading.then(load, load)
    }, 250)
  }

  const subscriptions = [
    orca.on('agent.status.changed', (event) => {
      // A snapshot already in flight may contain the old state; read again after it finishes.
      if (inFlight) refresh()
      const row = (event.terminalId && byKey.get(event.terminalId)) ||
        (event.sessionId && [...byKey.values()].find((agent) => agent.sessionId === event.sessionId))
      if (!row || row.stale) return refresh()
      row.state = event.state
      row.since = event.mainAgent?.stateStartedAt ?? event.receivedAt ?? Date.now()
      if (event.title) row.title = cleanTitle(event.title) || row.title
      emit()
    }),
    orca.on('workspace.created', refresh),
    orca.on('workspace.removed', refresh),
    orca.on('workspace.changed', refresh),
  ]
  refresh()
  const resync = setInterval(() => {
    if (!document.hidden && (servers || sources.some((s) => s.stale) || Date.now() - loadedAt >= RESYNC_EVERY)) refresh()
  }, SERVER_POLL)

  return () => {
    stopped = true
    clearTimeout(timer)
    clearInterval(resync)
    for (const sub of subscriptions) typeof sub === 'function' ? sub() : sub?.dispose?.()
  }
}
