// Only a confirmed empty roster can give way to samples. Keep the watcher running:
// real agents and source failures both end the demo immediately.
export const canPreview = (team) => !team.incomplete && !team.all.length

export function demoAgents(now = Date.now()) {
  return [
    ['codex', 'Codex', 'Storefront', 'Build the product gallery', 'working', 12],
    ['claude', 'Claude Code', 'Checkout', 'Approve the checkout migration', 'waiting', 8],
    ['gemini', 'Gemini', 'Mobile', 'Test offline mode', 'working', 6],
    ['codex', 'Codex', 'Checkout', 'Missing sandbox credentials', 'blocked', 3],
    ['opencode', 'OpenCode', 'Storefront', 'Add keyboard navigation', 'working', 4],
    ['claude', 'Claude Code', 'Mobile', 'Polish the sign-in screen', 'working', 2],
    ['codex', 'Codex', 'Storefront', 'Update the style guide', 'done', 5],
    ['gemini', 'Gemini', 'Mobile', 'Fix the launch screen', 'done', 1],
  ].map(([kind, label, workspace, title, state, minutes], i) => ({
    key: `demo:${i}`, kind, label, workspace, title, state, since: now - minutes * 60000,
    // No workspace or terminal IDs: samples can never be opened in Orca.
  }))
}
