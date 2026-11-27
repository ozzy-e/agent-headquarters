// Reads every agent on this Orca host for the HQ panel. A panel can only list the agents of the
// focused workspace; a worker can list every workspace and ask each one for its agents.

/** @param {import('orca/worker').OrcaWorkerApi} orca */
export default function activate(orca) {
  orca.panels.handle('office.snapshot', () => readOffice(orca))
}

/**
 * @param {import('orca/worker').OrcaWorkerApi} orca
 * @returns {Promise<{ agents: OfficeAgent[] }>}
 */
async function readOffice(orca) {
  const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
  // Without status (older hosts) every workspace is asked; with it, only ones with terminals.
  const live = workspaces.filter((w) => (w.status?.terminalCount ?? 1) > 0)
  const perWorkspace = await Promise.all(
    live.map(async (workspace) => {
      try {
        const { agents } = await orca.host.call('agents.list', { workspaceId: workspace.id })
        return agents.map((agent) => ({
          ...agent,
          workspaceId: workspace.id,
          workspaceName: workspace.name,
          project: workspace.project ?? null,
          branch: workspace.branch,
        }))
      } catch (error) {
        orca.log(`agents.list ${workspace.name}: ${error?.code ?? error}`)
        return []
      }
    }),
  )
  return { agents: perWorkspace.flat() }
}

/**
 * @typedef {{
 *   terminalId: string | null, title: string | null, agent: string | null,
 *   state: 'working' | 'blocked' | 'waiting' | 'done', stateStartedAt: number,
 *   sessionId?: string | null, task?: { title: string } | null,
 *   workspaceId: string, workspaceName: string, project: string | null, branch: string | null,
 * }} OfficeAgent
 */
