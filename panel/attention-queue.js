export const needsYou = (state) => state === 'waiting' || state === 'blocked'

export function attentionAgents(agents) {
  return agents
    .filter((agent) => !agent.stale && needsYou(agent.state))
    .sort((a, b) => a.since - b.since || a.key.localeCompare(b.key))
}

export function nextAttentionAgent(queue, selected) {
  if (!queue.length) return undefined
  const index = queue.findIndex((agent) => agent.key === selected)
  return queue[(index + 1) % queue.length]
}

export function elapsedState(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `for ${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `for ${hours} h` : `for ${Math.floor(hours / 24)} d`
}

const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text
}

export function createAttentionQueue({ trigger, tour, panel, canOpen, onToggle, onSelect, onOpen, onTour }) {
  const [dot, count] = trigger.children
  const heading = panel.querySelector('h2')
  const summary = panel.querySelector('.attention-summary')
  const list = panel.querySelector('ol')
  const feedback = panel.querySelector('.attention-feedback')
  const rows = new Map()
  let queue = []
  let live = new Map()
  let openAttempt = null
  let selectedKey = null

  trigger.onclick = () => {
    onToggle()
    if (!panel.hidden) (list.querySelector('.attention-select') ?? heading).focus()
  }
  tour.onclick = () => {
    const next = nextAttentionAgent(queue, selectedKey)
    if (!tour.hidden && next) onTour(next.key)
  }

  const makeRow = (key) => {
    const el = document.createElement('li')
    el.innerHTML = `<button type="button" class="attention-select"><strong></strong><span class="attention-meta"></span><span class="attention-state"><b></b> <span></span></span></button><button type="button" class="attention-open">Open in Orca</button>`
    const [select, open] = el.children
    const [title, meta, state] = select.children
    const [status, elapsed] = state.children
    select.onclick = () => { if (live.has(key)) onSelect(key) }
    open.onclick = async () => {
      const agent = live.get(key)
      if (!canOpen(agent)) return
      const attempt = openAttempt = { key }
      setText(feedback, '')
      if (!await onOpen(agent) && openAttempt === attempt) {
        setText(feedback, `Could not open ${live.get(key).title} in Orca.`)
      }
    }
    return { el, select, open, title, meta, state, status, elapsed }
  }

  return {
    render(agents, { visible, hasOffice, selected }) {
      queue = attentionAgents(agents)
      live = new Map(queue.map((agent) => [agent.key, agent]))
      selectedKey = selected
      const size = queue.length
      setText(count, `${size} need${size === 1 ? 's' : ''} you`)
      dot.classList.toggle('waiting', size > 0)
      trigger.setAttribute('aria-expanded', String(visible))
      if ((!hasOffice || !size) && document.activeElement === tour) trigger.focus()
      tour.hidden = !hasOffice || !size
      panel.hidden = !visible
      if (!visible || (openAttempt && !canOpen(live.get(openAttempt.key)))) {
        openAttempt = null
        setText(feedback, '')
      }
      if (!visible) return

      setText(summary, size ? `${size} ${size === 1 ? 'agent' : 'agents'}, oldest first` : 'No live agents need you right now.')
      const focused = list.contains(document.activeElement) ? document.activeElement : null
      const previousIndex = focused ? [...list.children].indexOf(focused.closest('li')) : -1
      for (const [key, row] of rows) {
        if (live.has(key)) continue
        row.el.remove()
        rows.delete(key)
      }
      let at = list.firstChild
      for (const agent of queue) {
        let row = rows.get(agent.key)
        if (!row) rows.set(agent.key, (row = makeRow(agent.key)))
        const where = [agent.workspace || 'Unknown workspace', agent.server || 'Local Orca'].join(' · ')
        setText(row.title, agent.title)
        setText(row.meta, `${agent.label} · ${where}`)
        setText(row.status, agent.state === 'blocked' ? 'Blocked' : 'Waiting')
        row.state.dataset.state = agent.state
        setText(row.elapsed, elapsedState(agent.since))
        row.open.hidden = !canOpen(agent)
        row.open.setAttribute('aria-label', `Open in Orca: ${agent.title}, ${agent.label}, ${where}`)
        if (row.el === at) at = at.nextSibling
        else list.insertBefore(row.el, at)
      }
      // Keep the same control through a reorder, or move to the nearest remaining row on removal.
      if (focused?.isConnected && !focused.hidden) {
        if (focused !== document.activeElement) focused.focus({ preventScroll: true })
      } else if (focused) {
        const previousRow = focused.closest('li')
        const row = previousRow?.isConnected ? previousRow : list.children[Math.min(previousIndex, size - 1)]
        const fallback = row?.querySelector('.attention-select') ?? heading
        fallback.focus()
      }
    },
    refreshElapsed() {
      if (panel.hidden) return
      for (const agent of queue) setText(rows.get(agent.key).elapsed, elapsedState(agent.since))
    },
  }
}
