// The worker focuses an existing terminal or shows its workspace. A paired server's IDs
// are not focus targets in this Orca; 'focused' is a placeholder, not a workspace ID.
const workspaceTarget = (agent) => agent.workspaceId === 'focused' ? null : agent.workspaceId

export function canOpenAgent(agent, api) {
  if (!agent || agent.stale || agent.server) return false
  // terminal.focus is worker-only and was added in API 1.7; older hosts need a real workspace.
  const terminalFocus = !api || api.major > 1 || (api.major === 1 && api.minor >= 7)
  return Boolean(workspaceTarget(agent) || (terminalFocus && agent.terminalId))
}

export async function openAgentInOrca(agent, request, api) {
  if (!canOpenAgent(agent, api)) return false
  const answer = await request('office.open', { terminalId: agent.terminalId, workspaceId: workspaceTarget(agent) })
  return (answer?.output ?? answer)?.opened === true
}
