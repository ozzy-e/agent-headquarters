// Live roster of every agent on this Orca host, normalized for the office.
//
// watchAgents(onChange) calls onChange(agents) with the full list whenever it changes and
// returns a function that stops watching. Each agent:
//   { key, label, kind, title, workspace, branch, state, since }
// `state` is 'working' | 'waiting' | 'blocked' | 'done'. `key` is stable for the agent's life.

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

export function watchAgents(onChange) {
  /** @type {Map<string, ReturnType<typeof normalize>>} */
  let byKey = new Map()
  let timer = 0
  let stopped = false
  let loading = Promise.resolve()
  let inFlight = false

  const emit = () => onChange([...byKey.values()])

  const load = async () => {
    if (stopped) return
    inFlight = true
    try {
      const rows = await readAll()
      if (stopped) return
      byKey = new Map(rows.map((row) => [row.key, row]))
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
      if (!row) return refresh()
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

  return () => {
    stopped = true
    clearTimeout(timer)
    for (const sub of subscriptions) typeof sub === 'function' ? sub() : sub?.dispose?.()
  }
}

async function readAll() {
  try {
    const answer = await orca.plugin.request('office.snapshot', {})
    const agents = answer?.agents ?? answer?.output?.agents ?? []
    return agents.map(normalize)
  } catch (error) {
    // No worker (not approved or not running): the focused workspace is still readable here.
    console.warn(`[hq] all-workspace roster unavailable (${error?.code ?? error}); showing the focused workspace`)
    const [{ agents }, context] = await Promise.all([
      orca.host.call('agents.list', {}),
      orca.host.call('workspace.readContext', {}).catch(() => null),
    ])
    return agents.map((agent) =>
      normalize({ ...agent, workspaceName: context?.displayName ?? '', branch: context?.branch ?? null }),
    )
  }
}

function normalize(agent) {
  const kind = agent.agent ?? 'agent'
  const label = AGENT_NAMES[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1)
  const key = agent.terminalId ?? agent.sessionId ?? `${agent.workspaceId}:${agent.title}`
  return {
    key,
    sessionId: agent.sessionId ?? null,
    label,
    kind,
    title: cleanTitle(agent.task?.title ?? agent.title ?? '') || label,
    // "CoT-Atlas" for a project's main checkout, "CoT-Atlas / fix-login" for one of its worktrees.
    workspace: [agent.project, agent.workspaceName === agent.branch && agent.project ? null : agent.workspaceName]
      .filter(Boolean)
      .join(' / '),
    branch: agent.branch ?? null,
    state: agent.state,
    since: agent.stateStartedAt ?? Date.now(),
  }
}

// Terminal titles carry spinners, agent glyphs and emoji ("⠋ π - 🐳 ORCA: Fix login").
function cleanTitle(title) {
  return title
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/^\S{1,2}\s+-\s+/u, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
