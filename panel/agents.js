import { cleanTitle } from './title.js'
import { createRosterReader } from './roster-snapshot.js'
import { isAgentState } from './team.js'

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

const timestamp = (value) => Number.isFinite(value) ? value : null

function sameAgent(a, b) {
  const terminalMatches = a.terminalId && a.terminalId === b.terminalId
  const sessionMatches = a.sessionId && a.sessionId === b.sessionId
  return (terminalMatches || sessionMatches) &&
    (terminalMatches || !a.terminalId || !b.terminalId) &&
    (sessionMatches || !a.sessionId || !b.sessionId)
}

function matchingLocalRow(rows, identity) {
  if (!identity.terminalId && !identity.sessionId) return null
  let match = null
  for (const row of rows) {
    if (row.server != null || !sameAgent(row, identity)) continue
    if (match) return null
    match = row
  }
  return match
}

export function watchAgents(onChange) {
  const readAll = createRosterReader(orca)
  /** @type {Map<string, import('./roster-snapshot.js').RosterAgent>} */
  let byKey = new Map()
  let lastEvents = new Map()
  let eventSequence = 0
  let timer
  let pending = false
  let stopped = false
  let inFlight = false
  let loadedAt = 0
  let servers = false
  let sources = []

  const emit = () => onChange([...byKey.values()], sources)

  const load = async () => {
    if (stopped || inFlight || timer !== undefined || !pending) return
    pending = false
    inFlight = true
    const eventsAtStart = eventSequence
    try {
      const roster = await readAll()
      if (stopped) return
      const next = new Map()
      const nextEvents = new Map()
      for (const row of roster.rows) {
        let before = null
        if (row.server == null) {
          const keyedBefore = byKey.get(row.key)
          if (keyedBefore && sameAgent(row, keyedBefore)) before = keyedBefore
          else if (!keyedBefore) {
            // A terminal ID may become available after a row was keyed by its session ID.
            const alias = matchingLocalRow(byKey.values(), row)
            if (alias && matchingLocalRow(roster.rows, alias) === row) before = alias
          }
        }
        const event = before && lastEvents.get(before.key)
        const comparable = before && row.statusAt != null && before.statusAt != null
        const newer = comparable && row.statusAt > before.statusAt
        // Snapshots own membership and metadata. Keep the displayed status when a snapshot
        // is provably older, or when it may have been captured just before a live event.
        const keepStatus = before && !newer && (
          row.stale || (comparable && row.statusAt < before.statusAt) ||
          (event && (event.sequence > eventsAtStart || (comparable && row.state !== before.state)))
        )
        next.set(row.key, keepStatus ? {
          ...row, state: before.state, since: before.since, statusAt: before.statusAt, title: before.title,
        } : row)
        if (event && (keepStatus || (comparable && !newer))) nextEvents.set(row.key, event)
      }
      lastEvents = nextEvents
      byKey = next
      servers = roster.servers
      sources = roster.sources
      loadedAt = Date.now()
      emit()
    } catch (error) {
      console.warn(`[hq] roster unavailable (${error?.code ?? error})`)
    } finally {
      inFlight = false
      // A burst whose debounce expired during the read needs exactly one follow-up.
      if (pending) void load()
    }
  }
  const refresh = () => {
    if (stopped) return
    pending = true
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      void load()
    }, 250)
  }

  const subscriptions = [
    orca.on('agent.status.changed', (event) => {
      if (stopped) return
      const row = matchingLocalRow(byKey.values(), event)
      if (!row || row.stale || !isAgentState(event.state)) return refresh()
      const receivedAt = timestamp(event.receivedAt)
      const statusAt = timestamp(event.mainAgent?.stateStartedAt) ?? receivedAt
      const previousEvent = lastEvents.get(row.key)
      if (statusAt != null && row.statusAt != null && statusAt < row.statusAt) return
      if (statusAt === row.statusAt && receivedAt != null && previousEvent?.receivedAt != null && receivedAt < previousEvent.receivedAt) return
      lastEvents.set(row.key, { sequence: ++eventSequence, receivedAt })
      byKey.set(row.key, {
        ...row,
        state: event.state,
        since: statusAt ?? Date.now(),
        statusAt,
        title: (event.title && cleanTitle(event.title)) || row.title,
      })
      if (inFlight) refresh()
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
