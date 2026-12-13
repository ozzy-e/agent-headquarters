// @ts-check
/** @typedef {'waiting' | 'blocked' | 'working' | 'done'} State */
/** @param {unknown} state
 * @returns {state is 'waiting' | 'blocked'} */
export const needsYou = (state) => state === 'waiting' || state === 'blocked'

/** @param {unknown} state
 * @returns {state is State} */
export const isAgentState = (state) => needsYou(state) || state === 'working' || state === 'done'

// Group once per update, never on a click or keystroke. Keep the floor in arrival order.
/** @template {{key: string, state: State, stale?: boolean, since: number}} T
 * @param {T[]} agents
 * @param {{stale: boolean}[]} [sources] */
export function groupAgents(agents, sources = []) {
  /** @type {{live: T[], needs: T[], working: T[], done: T[], offline: T[]}} */
  const team = { live: [], needs: [], working: [], done: [], offline: [] }
  for (const agent of agents) {
    if (agent.stale) {
      team.offline.push(agent)
      continue
    }
    team.live.push(agent)
    team[needsYou(agent.state) ? 'needs' : agent.state].push(agent)
  }
  team.needs.sort((a, b) => a.since - b.since || a.key.localeCompare(b.key))
  team.working.sort((a, b) => b.since - a.since)
  team.done.sort((a, b) => b.since - a.since)
  const incomplete = team.offline.length > 0 || sources.some((source) => source.stale)
  return { ...team, incomplete, all: team.needs.concat(team.working, team.done, team.offline) }
}

/** @template {{key: string}} T
 * @param {T[]} queue
 * @param {string | null} selected */
export function nextAttentionAgent(queue, selected) {
  if (!queue.length) return undefined
  const index = queue.findIndex((agent) => agent.key === selected)
  return queue[(index + 1) % queue.length]
}

/** @param {number} at */
export function elapsedState(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `for ${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `for ${hours} h` : `for ${Math.floor(hours / 24)} d`
}
