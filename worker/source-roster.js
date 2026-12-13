import { isAgentState } from '../panel/team.js'

/** One last-good agent list per discovered source, including sources with no cached agents. */
export function createSourceRoster(kind) {
  let byId = new Map()
  return (reads, complete) => {
    // An incomplete discovery cannot establish that any of the missing sources went away.
    const next = new Map()
    if (!complete) {
      for (const [id, source] of byId) next.set(id, { ...source, stale: true })
    }
    for (const { id, label, agents } of reads) {
      // A malformed source, like a failed read, cannot clear the last good roster.
      const stale = agents === null || agents.some((a) => !isAgentState(a.state))
      const prior = byId.get(id)
      next.set(id, {
        id, label, stale, agents: stale ? prior?.agents ?? [] : agents,
        updatedAt: stale ? prior?.updatedAt : Date.now(),
      })
    }
    byId = next
    return {
      agents: [...next.values()].flatMap(({ agents, stale }) => agents.map((agent) => ({ ...agent, stale }))),
      sources: [...next.values()].map(({ id, label, stale, updatedAt }) => ({
        kind, id, label, stale, ...(updatedAt == null ? {} : { updatedAt }),
      })),
    }
  }
}
