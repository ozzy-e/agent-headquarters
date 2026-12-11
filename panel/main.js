import { watchAgents } from './agents.js'
import { canOpenAgent, openAgentInOrca } from './agent-focus.js'
import { createAttentionQueue, elapsedState, needsYou } from './attention-queue.js'
import { createOfficeLifecycle } from './office-lifecycle.js'
import { graphicsReport } from './graphics-report.js'
import { DEFAULT_HUB, HUBS, hubById } from './hubs.js'
import { createTag, tagText } from './tags.js'

const STATE_TEXT = { working: 'Working', waiting: 'Needs you', blocked: 'Blocked, needs you', done: 'Done' }
const TAGS_HINT = { all: 'Every agent on the floor.', active: 'Working and waiting agents only.', off: 'No name tags on the floor.' }
const ORDER = { waiting: 0, blocked: 0, working: 1, done: 2 }

const $ = (id) => document.getElementById(id)
let agents = []
let selected = null
let office = null // only while the scene is available and Office is selected
let officeFailure = null
let mode = 'office'
let tab = null // 'attention' | 'agents' | 'settings' | null
let selectedFromAttention = false
let currentWing = null
let rosterQuery = ''
let rosterState = 'all'
let rosterIncomplete = false
let activity = []
let activityId = 0

// Settings live in localStorage when the panel may use it, else for this session only.
const SETTINGS_KEY = 'hq.settings'
const MODE_KEY = 'hq.mode'
try {
  if (localStorage.getItem(MODE_KEY) === 'roster') mode = 'roster'
} catch {}
const CHOICES = {
  tags: ['all', 'active', 'off'],
  tagLabel: ['agent', 'task', 'project'],
  breaks: ['desk', 'relax', 'mingle'],
  camera: ['auto', 'isometric', 'overhead'],
  lighting: ['auto', 'golden', 'overcast', 'night'],
  ceoAvatar: ['man', 'woman'],
}
const settings = {
  hub: DEFAULT_HUB,
  tags: 'all',
  tagLabel: 'agent',
  breaks: 'relax',
  camera: 'auto',
  lighting: 'auto',
  ceoAvatar: 'man',
  city: true,
  saver: false,
  daylight: false,
  tree: false,
  weather: true,
  ticker: true,
}
const SWITCHES = ['city', 'saver', 'daylight', 'tree', 'weather', 'ticker']
const saveSettings = () => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {}
}
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
  for (const key of SWITCHES) {
    if (typeof saved?.[key] === 'boolean') settings[key] = saved[key]
  }
  for (const [key, values] of Object.entries(CHOICES)) {
    if (values.includes(saved?.[key])) settings[key] = saved[key]
  }
  if (hubById(saved?.hub)) settings.hub = saved.hub
} catch {}

// The roster rows and the detail card are built once and updated in place, so a status event
// does not throw away the row or button that has keyboard focus.
const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text
}
const rows = new Map() // agent key -> { el, set(agent) }
const rosterList = $('roster-list')
const rosterSummary = $('roster-summary-text')
const rosterClear = $('roster-clear')
const emptyRoster = Object.assign(document.createElement('div'), { className: 'empty' })
const makeRow = (key) => {
  const el = document.createElement('button')
  el.type = 'button'
  el.innerHTML = `<i aria-hidden="true"></i><span class="name"></span><span class="row-status"></span><span class="sub"></span><span class="desk"></span>`
  const [dot, name, status, sub, desk] = el.children
  el.onclick = () => choose(key === selected ? null : key)
  return {
    el,
    set(agent) {
      el.className = 'row' + (key === selected ? ' selected' : '')
      dot.className = agent.stale ? 'dot' : `dot ${agent.state}`
      status.className = agent.stale ? 'row-status' : `row-status ${agent.state}`
      setText(name, agent.title)
      const wait = needsYou(agent.state) ? ` · ${sinceShort(agent.since)}` : ''
      const state = agent.state === 'blocked' ? 'Blocked' : STATE_TEXT[agent.state]
      setText(status, agent.stale ? `Last seen: ${state}` : state + wait)
      setText(sub, [agent.label, agent.workspace].filter(Boolean).join(' · '))
      const number = office?.deskOf(key)
      setText(desk, office ? (number ? `Desk ${number}` : 'No desk') : '')
    },
  }
}
const sinceShort = (at) => {
  const minutes = Math.floor((Date.now() - at) / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}
const STATE_FILTER = {
  all: () => true,
  needs: needsYou,
  working: (state) => state === 'working',
  done: (state) => state === 'done',
}
// Search, state and wing narrow the roster; only the rows that pass are in the list, so arrow
// keys move between visible rows alone.
const visibleAgents = (sorted) => {
  const query = rosterQuery.trim().toLowerCase()
  return sorted.filter(
    (a) =>
      !(rosterState === 'needs' && a.stale) &&
      STATE_FILTER[rosterState](a.state) &&
      (!currentWing || a.workspace === currentWing) &&
      (!query || [a.title, a.label, a.workspace, a.branch].some((text) => text?.toLowerCase().includes(query))),
  )
}
// The workspaces in the wing picker, rebuilt only when the set changes so an open picker stays put.
const wingPicker = $('roster-wing')
let wingsShown = ''
const renderWings = () => {
  const wings = [...new Set(agents.map((a) => a.workspace).filter(Boolean))]
  if (currentWing && !wings.includes(currentWing)) wings.push(currentWing)
  wings.sort((a, b) => a.localeCompare(b))
  const shown = wings.join('\n')
  if (shown !== wingsShown) {
    wingsShown = shown
    wingPicker.replaceChildren(new Option('All wings', ''), ...wings.map((wing) => new Option(wing, wing)))
  }
  wingPicker.value = currentWing ?? ''
}
const renderRoster = (sorted) => {
  renderWings()
  const live = new Set(sorted.map((a) => a.key))
  for (const [key, row] of rows) {
    if (live.has(key)) continue
    row.el.remove()
    rows.delete(key)
  }
  const shown = visibleAgents(sorted)
  setText(rosterSummary, `${shown.length} of ${sorted.length} agents`)
  rosterClear.hidden = !rosterQuery && !currentWing && rosterState === 'all'
  if (!shown.length) {
    emptyRoster.textContent = sorted.length ? 'No agents match these filters.' :
      rosterIncomplete ? 'No agents available to show.' : 'No agents running.'
    return rosterList.replaceChildren(emptyRoster)
  }
  emptyRoster.remove()
  const order = [...shown]
  // Moving a focused row out and back in blurs it; put the focus back where it was.
  const focused = rosterList.contains(document.activeElement) ? document.activeElement : null
  let at = rosterList.firstChild
  for (const item of order) {
    let el = item
    if (!(item instanceof Element)) {
      let row = rows.get(item.key)
      if (!row) rows.set(item.key, (row = makeRow(item.key)))
      row.set(item)
      el = row.el
    }
    if (el === at) at = at.nextSibling
    else rosterList.insertBefore(el, at)
  }
  // Whatever is left after the last visible row is filtered out or an unused heading.
  while (at) {
    const next = at.nextSibling
    at.remove()
    at = next
  }
  if (focused && document.activeElement !== focused && focused.isConnected) focused.focus({ preventScroll: true })
}

const detail = $('detail')
detail.innerHTML = `<button type="button" class="close" title="Close agent details" aria-label="Close agent details">×</button><div class="title"></div><div class="meta"></div><div class="meta"><i aria-hidden="true"></i><span></span></div><button type="button" class="open-orca" hidden>Open in Orca</button><button type="button" class="back">Back to floor</button>`
const detailClose = detail.querySelector('.close')
const detailBack = detail.querySelector('.back')
detailClose.onclick = () => {
  const row = rows.get(selected)?.el
  const fromAttention = selectedFromAttention
  choose(null)
  if (!fromAttention && fullRoster()) (row?.isConnected ? row : rosterSearch).focus()
}
detailBack.onclick = () => choose(null)
const openButton = detail.querySelector('.open-orca')
const canOpenInOrca = (agent) => canOpenAgent(agent, orca.api)
const openInOrca = async (agent) => {
  try {
    return await openAgentInOrca(agent, (name, input) => orca.plugin.request(name, input), orca.api)
  } catch (error) {
    console.warn(`[hq] could not open the agent in Orca (${error?.code ?? error})`)
    return false
  }
}
let detailFeedbackTimer
openButton.onclick = async () => {
  const agent = agents.find((a) => a.key === selected)
  if (!canOpenInOrca(agent) || await openInOrca(agent) || agent.key !== selected) return
  setText(openButton, 'Could not open')
  clearTimeout(detailFeedbackTimer)
  detailFeedbackTimer = setTimeout(() => setText(openButton, 'Open in Orca'), 2500)
}
const renderDetail = () => {
  detailBack.hidden = !office
  if (tab === 'attention') return detail.classList.remove('open')
  if (selected === 'you') {
    const [where, status] = detail.querySelectorAll('.meta')
    setText(detail.querySelector('.title'), 'You')
    setText(where, 'The CEO')
    status.firstChild.className = 'dot done'
    setText(status.lastChild, 'Keeping an eye on the office')
    openButton.hidden = true
    detail.classList.add('open')
    return
  }
  const agent = agents.find((a) => a.key === selected)
  detail.classList.toggle('open', !!agent)
  if (!agent) return
  const [where, status] = detail.querySelectorAll('.meta')
  setText(detail.querySelector('.title'), agent.title)
  setText(where, [agent.label, agent.workspace, agent.branch].filter(Boolean).join(' · '))
  status.firstChild.className = agent.stale ? 'dot' : `dot ${agent.state}`
  setText(status.lastChild, agent.stale ? `Last seen: ${STATE_TEXT[agent.state]}` : `${STATE_TEXT[agent.state]} · ${elapsedState(agent.since)}`)
  const canOpen = canOpenInOrca(agent)
  if (!canOpen && document.activeElement === openButton) detailClose.focus()
  openButton.hidden = !canOpen
}

const attentionTrigger = $('tab-attention')
const attention = createAttentionQueue({
  trigger: attentionTrigger,
  tour: $('attention-tour'),
  panel: $('attention-queue'),
  canOpen: canOpenInOrca,
  onToggle: () => openTab('attention'),
  onSelect: (key) => {
    tab = null
    choose(key)
    selectedFromAttention = true
    detailClose.focus()
  },
  onOpen: openInOrca,
  onTour: (key) => choose(key, true),
})
const fullRoster = () => mode === 'roster' || officeFailure !== null
const render = () => {
  setText($('working-count'), `${agents.filter((agent) => !agent.stale && agent.state === 'working').length} working`)
  setText($('done-count'), `${agents.filter((agent) => !agent.stale && agent.state === 'done').length} done`)
  attention.render(agents, { visible: tab === 'attention', hasOffice: Boolean(office), selected })

  const roster = fullRoster()
  document.body.classList.toggle('roster-mode', roster)
  $('mode-office').setAttribute('aria-pressed', String(mode === 'office'))
  $('mode-roster').setAttribute('aria-pressed', String(mode === 'roster'))
  document.body.classList.toggle('office-ready', !!office)
  $('tab-agents').hidden = roster
  $('office-location').hidden = roster
  $('office').hidden = roster
  $('backdrop').hidden = roster
  for (const name of ['agents', 'settings']) $(`tab-${name}`).setAttribute('aria-expanded', String(tab === name))
  $('roster').hidden = tab === 'attention' || (!roster && tab !== 'agents')
  $('settings').hidden = tab !== 'settings'
  if (!$('roster').hidden) renderRoster([...agents].sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.since - a.since))
  renderDetail()
}

const choose = (key, cinematic = false) => {
  const restoreFocus = !key && selectedFromAttention && detail.contains(document.activeElement)
  selectedFromAttention = false
  if (key !== selected) {
    clearTimeout(detailFeedbackTimer)
    setText(openButton, 'Open in Orca')
  }
  selected = key
  office?.select(key, cinematic)
  // The full roster stays in place when a row opens its detail card.
  if (key && !fullRoster()) tab = null
  render()
  if (restoreFocus) attentionTrigger.focus()
}

const openTab = (name) => {
  tab = tab === name ? null : name
  render()
}
$('tab-agents').onclick = () => openTab('agents')
$('tab-settings').onclick = () => openTab('settings')
// Arrow keys, Home and End move between roster rows; Enter or Space selects, as for any button.
// Down from the search field steps into the list.
const rosterSearch = $('roster-search')
$('roster').addEventListener('keydown', (e) => {
  const list = [...rosterList.querySelectorAll('.row')]
  if (e.target === rosterSearch && e.key === 'ArrowDown' && list.length) {
    e.preventDefault()
    return list[0].focus()
  }
  const at = list.indexOf(document.activeElement)
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key]
  if (at < 0 || to === undefined) return
  e.preventDefault()
  list[Math.max(0, Math.min(list.length - 1, to))].focus()
})
rosterSearch.addEventListener('input', () => {
  rosterQuery = rosterSearch.value
  render()
})
$('roster-state').addEventListener('change', (e) => {
  rosterState = e.target.value
  render()
})
// A wing narrows the roster and highlights that workspace in the office.
wingPicker.addEventListener('change', () => {
  currentWing = wingPicker.value || null
  applyOptions()
  render()
})
rosterClear.onclick = () => {
  rosterQuery = ''
  rosterState = 'all'
  currentWing = null
  rosterSearch.value = ''
  for (const radio of document.querySelectorAll('input[name="rosterState"]')) radio.checked = radio.value === 'all'
  wingPicker.value = ''
  applyOptions()
  render()
  rosterSearch.focus()
}


// The activity ticker: the last few changes worth a glance, worked out by comparing each roster
// with the one before. The first roster is the starting point, not news.
const TICKER_SIZE = 3
const ticker = $('ticker')
const ticks = new Map() // activity id -> element
const noteActivity = (next) => {
  const before = new Map(agents.map((a) => [a.key, a]))
  const staleKeys = new Set(next.filter((a) => a.stale).map((a) => a.key))
  activity = activity.filter((item) => !staleKeys.has(item.key))
  const at = Date.now()
  for (const agent of next) {
    const prior = before.get(agent.key)
    // Losing coverage or regaining it is not an observed agent transition.
    if (agent.stale || prior?.stale) continue
    const was = prior?.state
    let what = null
    if (was === undefined) what = 'joined'
    else if (needsYou(agent.state) && !needsYou(was)) what = agent.state === 'blocked' ? 'is blocked' : 'needs you'
    else if (agent.state === 'done' && was !== 'done') what = 'finished'
    if (what) activity.unshift({ id: ++activityId, key: agent.key, title: agent.title, what, state: agent.state, at })
  }
  activity = activity.slice(0, TICKER_SIZE)
}
const renderTicker = () => {
  ticker.hidden = !settings.ticker || !activity.length
  if (ticker.hidden) return
  const live = new Set(activity.map((item) => item.id))
  for (const id of ticks.keys()) if (!live.has(id)) ticks.delete(id)
  const focused = ticker.contains(document.activeElement) ? document.activeElement : null
  ticker.replaceChildren(
    ...activity.map((item) => {
      let li = ticks.get(item.id)
      if (!li) {
        li = document.createElement('li')
        li.innerHTML = `<button type="button"><i aria-hidden="true"></i><span class="who"></span><span class="what"></span><time></time></button>`
        const [dot, who, what, time] = li.firstChild.children
        dot.className = `dot ${item.state}`
        who.textContent = item.title
        what.textContent = item.what
        time.dateTime = new Date(item.at).toISOString()
        time.textContent = new Date(item.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        li.firstChild.title = `Show ${item.title}`
        li.firstChild.onclick = () => agents.some((a) => a.key === item.key) && choose(item.key)
        ticks.set(item.id, li)
      }
      return li
    }),
  )
  if (focused?.isConnected) focused.focus({ preventScroll: true })
}

const inspect = $('inspect')
const showInspect = (info) => {
  if (!info || tab || fullRoster()) {
    inspect.hidden = true
    return
  }
  const meta = [info.label, info.workspace, info.branch].filter(Boolean).join(' · ')
  inspect.innerHTML = `<b></b><span></span>`
  inspect.querySelector('b').textContent = info.key ? (info.title || info.label) : `Desk ${info.desk} · empty`
  inspect.querySelector('span').textContent = [meta || info.state, info.desk ? `Desk ${info.desk}` : ''].filter(Boolean).join(' · ')
  inspect.hidden = false
  inspect.style.left = `${Math.max(8, Math.min(info.x + 14, innerWidth - 240))}px`
  inspect.style.top = `${Math.max(8, Math.min(info.y + 14, innerHeight - 70))}px`
}

const form = $('settings')
const hubPicker = $('hubs')
const hubDetails = $('hub-details')
let activeHub = null
let hubChange = null
for (const hub of HUBS) {
  const tile = document.createElement('label')
  tile.className = 'hub'
  tile.style.setProperty('--sky', `url("${hub.skyline}")`)
  tile.innerHTML = `<input type="radio" name="hub" /><b></b><small></small>`
  tile.querySelector('input').value = hub.id
  tile.querySelector('b').textContent = hub.shortName
  tile.querySelector('small').textContent = hub.region
  hubPicker.append(tile)
}
const showHub = () => {
  const hub = hubById(settings.hub)
  form.elements.hub.value = hub.id
  hubDetails.textContent = `${hub.shortName} is known for ${hub.knownFor}.`
  const shown = activeHub ?? (office ? hubById(DEFAULT_HUB) : hub)
  $('office-location').textContent = shown.shortName
  // CSS preview art is also gated by the active Office scene (see .office-ready .hub).
  if (office && $('hub-backdrop').getAttribute('src') !== shown.skyline) $('hub-backdrop').src = shown.skyline
}
showHub()

const syncHub = async () => {
  const scene = office
  const hub = hubById(settings.hub)
  if (!scene || (hub === activeHub && !hubChange)) return
  const change = (hubChange = {})
  hubDetails.textContent = `Moving to ${hub.shortName}…`
  try {
    await scene.setHub(hub)
    if (hubChange === change) activeHub = hub
  } catch (error) {
    if (hubChange !== change) return
    console.error('[hq] hub switch failed', error)
    hubDetails.textContent = `Could not open ${hub.shortName}.`
    return
  } finally {
    if (hubChange === change) hubChange = null
  }
  if (activeHub === hub && office === scene) showHub()
}

// The tag preview in Settings: three sample agents drawn with the real tag.
const PREVIEW = [
  { state: 'working', kind: 'claude', label: 'Claude Code', title: 'Fix the login flow', workspace: 'my-app' },
  { state: 'waiting', kind: 'codex', label: 'Codex', title: 'Add billing export', workspace: 'billing' },
  { state: 'done', kind: 'gemini', label: 'Gemini', title: 'Write release notes', workspace: 'docs' },
].map((agent) => {
  const tag = createTag()
  $('tag-preview').append(tag.el)
  return { agent, tag }
})
const BREAKS_HINT = {
  desk: 'Finished agents stay seated at their desks.',
  relax: 'Finished agents head to the lounge, café, coffee bar or a game.',
  mingle: 'Finished agents hop between hangouts and seek each other out.',
}
const applyOptions = () => {
  const { hub, ...options } = settings // the hub goes through setHub
  const { city, saver, tagLabel, breaks } = options
  $('backdrop').classList.toggle('skyline-off', !city)
  document.body.classList.toggle('saver', saver)
  for (const { agent, tag } of PREVIEW) {
    const [main, sub] = tagText(agent, tagLabel)
    tag.set({ ...agent, main, sub })
  }
  $('breaks-hint').textContent = BREAKS_HINT[breaks]
  $('tags-hint').textContent = TAGS_HINT[options.tags]
  renderTicker()
  office?.setOptions({ ...options, wing: currentWing })
}

const { elements } = form
for (const key of Object.keys(CHOICES)) elements[key].value = settings[key]
for (const key of SWITCHES) elements[key].checked = settings[key]
applyOptions()
// The worker sends the notifications, so its switch lives in the plugin's storage, where the
// worker reads it; absent means on.
elements.notify.checked = true
orca.storage.get('notify').then((value) => (elements.notify.checked = value !== false)).catch(() => {})
form.addEventListener('change', (event) => {
  if (event.target.name === 'hub') {
    settings.hub = event.target.value
    saveSettings()
    showHub()
    return void syncHub()
  }
  if (event.target.name === 'notify') return void orca.storage.set('notify', elements.notify.checked).catch((error) => console.warn(`[hq] notification setting not saved (${error?.code ?? error})`))
  for (const key of Object.keys(CHOICES)) settings[key] = elements[key].value
  for (const key of SWITCHES) settings[key] = elements[key].checked
  saveSettings()
  applyOptions()
  render()
})

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  if (tab === 'attention') {
    openTab('attention')
    attentionTrigger.focus()
    return
  }
  const row = rows.get(selected)?.el
  const opener = tab && $(`tab-${tab}`)
  const detailFocused = detail.contains(document.activeElement)
  const fromAttention = selectedFromAttention
  tab = null
  choose(null)
  if (opener && !opener.hidden) opener.focus()
  else if (!fromAttention && detailFocused && fullRoster()) (row?.isConnected ? row : rosterSearch).focus()
})
// Keep elapsed times current without replacing a focused queue control.
setInterval(() => {
  if (selected) renderDetail()
  attention.refreshElapsed()
}, 30000)

const renderSourceHealth = (sources) => {
  const unavailable = sources.filter((s) => s.stale).map((s) => {
    const label = s.kind === 'workspace' ? `Workspace “${s.label || s.id}”`
      : s.kind === 'server' ? `Paired host “${s.label || s.id}”` : s.label
    return Number.isFinite(s.updatedAt) ? `${label} (last updated ${new Date(s.updatedAt).toLocaleString()})` : label
  })
  rosterIncomplete = unavailable.length > 0
  const message = rosterIncomplete ? `Not live: ${unavailable.join(', ')}.` : ''
  const fallback = sources.some((s) => s.kind === 'focused' && !s.stale) ? ' Using focused workspace fallback.' : ''
  setText($('source-health'), (message + fallback).trim())
}

// The office places everyone on its first sync, so it must not sync before the roster loads.
let loaded = false
watchAgents((next, sources = []) => {
  if (loaded) noteActivity(next)
  agents = next
  loaded = true
  renderSourceHealth(sources)
  renderTicker()
  if (selected && selected !== 'you' && !agents.some((a) => a.key === selected)) choose(null)
  office?.setAgents(agents)
  render()
})

const status = $('office-status')
const statusText = $('office-status-text')
const retry = $('office-retry')
const reportDetails = $('graphics-details')
const setOfficeStatus = (message = '', failed = false) => {
  status.hidden = !message
  setText(statusText, message)
  retry.hidden = !failed
  reportDetails.hidden = true
  reportDetails.open = false
  $('graphics-report').textContent = ''
}
const lifecycle = createOfficeLifecycle({
  async loadOffice(signal) {
    const { createOffice } = await import('./office.js')
    signal.throwIfAborted()
    return createOffice($('office'), { onPick: choose, onHover: showInspect, signal })
  },
  onLoading() {
    officeFailure?.abort()
    officeFailure = null
    setOfficeStatus('Opening the office…')
    render()
  },
  onReady(scene) {
    office = scene
    officeFailure = null
    setOfficeStatus()
    showHub()
    applyOptions()
    if (loaded) scene.setAgents(agents)
    scene.select(selected)
    void syncHub()
    render()
  },
  onError(error) {
    office = null
    activeHub = null
    hubChange = null
    const failure = (officeFailure = new AbortController())
    console.error('[hq]', error)
    setOfficeStatus(`The office could not open: ${error?.message ?? error}. Your roster is still available.`, true)
    render()
    // Say why in the browser's words, and discard reports for an office the user has left.
    graphicsReport(failure.signal).then((report) => {
      if (officeFailure !== failure) return
      console.warn(`[hq] graphics report\n${report}`)
      $('graphics-report').textContent = report
      reportDetails.hidden = false
    }).catch((error) => {
      if (!failure.signal.aborted) console.warn('[hq] graphics report unavailable', error)
    })
  },
})
retry.onclick = () => {
  $('mode-office').focus()
  void lifecycle.retry()
}
const setMode = (next) => {
  if (mode === next) return
  mode = next
  try {
    localStorage.setItem(MODE_KEY, mode)
  } catch {}
  if (tab === 'agents') tab = null
  if (mode === 'roster') {
    lifecycle.setVisible(false)
    office = null
    hubChange = null
    officeFailure?.abort()
    officeFailure = null
    inspect.hidden = true
    setOfficeStatus()
  }
  render()
  if (mode === 'office') lifecycle.setVisible(true)
}
$('mode-office').onclick = () => setMode('office')
$('mode-roster').onclick = () => setMode('roster')
render()
lifecycle.setVisible(mode === 'office')
