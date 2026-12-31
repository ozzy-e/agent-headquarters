import { cleanTitle } from './title.js'
import { isAgentState } from './team.js'

/** @typedef {{ kind: 'workspace' | 'server' | 'workspace-discovery' | 'server-discovery' | 'snapshot' | 'focused', id: string, label: string, stale: boolean, updatedAt?: number }} RosterSource */
/** @typedef {ReturnType<typeof normalize>} RosterAgent */

const AGENT_NAMES = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini',
  omp: 'omp',
  opencode: 'OpenCode',
  opencode2: 'OpenCode',
  cursor: 'Cursor',
  copilot: 'Copilot',
  droid: 'Droid',
  grok: 'Grok',
  kimi: 'Kimi',
}
const SNAPSHOT_TIMEOUT = 10000
const HOST_TIMEOUT = 8000

export function createRosterReader(orca) {
  /** @type {{ rows: RosterAgent[], sources: RosterSource[], servers: boolean }} */
  let previous = { rows: [], sources: [], servers: false }
  const focusedById = new Map()
  let degraded = false

  return async function readRoster() {
    let roster
    let failure
    try {
      const answer = await orca.plugin.request('office.snapshot', {}, { timeoutMs: SNAPSHOT_TIMEOUT })
      const agents = answer?.agents ?? answer?.output?.agents
      if (!Array.isArray(agents)) throw new Error('missing agents')
      const sources = answer?.sources ?? answer?.output?.sources ?? []
      const servers = (answer?.servers ?? answer?.output?.servers ?? []).length > 0
      roster = { rows: keyed(agents), sources, servers }
      if (!sources.some((s) => s.kind === 'workspace-discovery' && s.stale)) {
        if (degraded) console.warn('[hq] all-workspace roster available again')
        degraded = false
        focusedById.clear()
        return (previous = roster)
      }
      failure = 'local workspace discovery failed'
    } catch (error) {
      failure = error?.code ?? error
      roster = {
        rows: previous.rows.map((row) => ({ ...row, stale: true })),
        sources: [
          ...previous.sources.filter((s) => s.kind !== 'snapshot' && s.kind !== 'focused').map((s) => ({ ...s, stale: true })),
          { kind: 'snapshot', id: 'all', label: 'All-workspace roster', stale: true },
        ],
        servers: previous.servers,
      }
    }
    if (!degraded) console.warn(`[hq] all-workspace roster unavailable (${failure}); trying the focused workspace`)
    degraded = true

    const focused = await readFocused(orca).catch(() => null)
    const resolved = focused !== null && (focused.id !== null || focused.rows.length > 0)
    if (resolved) focusedById.set(focused.id, focused)
    for (const cached of focusedById.values()) {
      const index = roster.sources.findIndex((s) => s.kind === 'workspace' && s.id === cached.id)
      const source = roster.sources[index]
      if (source && !source.stale) {
        // A fresh worker read supersedes any focused cache for this workspace.
        focusedById.delete(cached.id)
        continue
      }
      const stale = cached !== focused
      roster.rows = overlayFocused(roster.rows, cached, stale)
      if (cached.id) {
        const health = { kind: 'workspace', id: cached.id, label: source?.label || cached.label, stale }
        if (source) roster.sources = roster.sources.map((s, i) => i === index ? health : s)
        else roster.sources = [...roster.sources, health]
      }
    }
    roster.sources = [...roster.sources, { kind: 'focused', id: 'focused', label: 'Focused workspace', stale: !resolved }]
    return (previous = roster)
  }
}

async function readFocused(orca) {
  const signal = AbortSignal.timeout(HOST_TIMEOUT)
  const context = async () => {
    try {
      return await orca.host.call('workspace.readContext', {}, { signal })
    } catch {
      return undefined // Older hosts can still list the focused agents without a usable context.
    }
  }
  const before = await context()
  const { agents } = await orca.host.call('agents.list', {}, { signal })
  const after = await context()
  const identity = (w) => w?.workspaceId ?? (w && JSON.stringify([w.displayName, w.branch]))
  if (before !== undefined && after !== undefined && identity(before) !== identity(after)) return null
  // Only a stable explicit ID lets an empty focused read clear a cached workspace.
  const id = before?.workspaceId === after?.workspaceId ? before?.workspaceId ?? null : null
  const where = after ?? before
  return {
    id,
    label: where?.displayName || id || 'Focused workspace',
    rows: keyed(agents.map((agent) => ({
      ...agent,
      workspaceId: id ?? 'focused',
      workspaceName: where?.displayName ?? '',
      branch: where?.branch ?? null,
    }))),
  }
}

function overlayFocused(rows, focused, stale) {
  const next = new Map()
  const focusedKeys = new Set(focused.rows.map((row) => row.key))
  for (const row of rows) {
    const replace = !row.server && row.stale && (
      (focused.id && row.workspaceId === focused.id) ||
      (row.workspaceId === 'focused' && focusedKeys.has(row.key) && (focused.id || row.terminalId || row.sessionId))
    )
    if (!replace) next.set(row.key, row)
  }
  for (const row of focused.rows) {
    if (!next.has(row.key)) next.set(row.key, { ...row, stale })
  }
  return [...next.values()]
}

// Agents without a terminal or session are keyed by workspace, kind and order, not by title:
// titles change while an agent works, and a new key would send it to a new desk.
function keyed(agents) {
  const seen = new Map()
  return agents.map((agent) => {
    let key = agent.terminalId ?? agent.sessionId
    if (!key) {
      const base = `${agent.workspaceId}:${agent.agent ?? 'agent'}`
      const n = seen.get(base) ?? 0
      seen.set(base, n + 1)
      key = `${base}#${n}`
    }
    // Local and paired sources do not share a terminal/session namespace.
    return normalize(agent, JSON.stringify([agent.server ?? null, key]))
  })
}

function normalize(agent, key) {
  if (!isAgentState(agent.state)) throw new Error('unknown agent state')
  const kind = agent.agent ?? 'agent'
  const label = AGENT_NAMES[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1)
  const statusAt = Number.isFinite(agent.stateStartedAt) ? agent.stateStartedAt : null
  return {
    key,
    sessionId: agent.sessionId ?? null,
    terminalId: agent.terminalId ?? null,
    workspaceId: agent.workspaceId ?? null,
    server: agent.server ?? null,
    stale: agent.stale === true,
    label,
    kind,
    title: cleanTitle(agent.task?.title ?? agent.title ?? '') || label,
    project: agent.project || null,
    // "CoT-Atlas" for a project's main checkout, "CoT-Atlas / fix-login" for one of its worktrees.
    workspace: [agent.project, agent.workspaceName === agent.branch && agent.project ? null : agent.workspaceName]
      .filter(Boolean)
      .join(' / '),
    branch: agent.branch ?? null,
    state: agent.state,
    statusAt,
    since: statusAt ?? Date.now(),
  }
}
