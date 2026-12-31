import { milestone, photoCaption, profile, profileId, savedProfiles, setupPhoto } from './studio.js'
import { setupWeekly } from './weekly.js'
import { createDaily, duration, recap } from './daily.js'
import { watchAgents } from './agents.js'
import { canPreview, demoAgents } from './demo.js'
import { canOpenAgent, openAgentInOrca } from './agent-focus.js'
import { elapsedState, groupAgents, needsYou, nextAttentionAgent } from './team.js'
import { createOfficeLifecycle } from './office-lifecycle.js'
import { graphicsReport } from './graphics-report.js'
import { DEFAULT_HUB, HUBS, hubById } from './hubs.js'
import { createTag, tagText } from './tags.js'

const STATE_TEXT = { working: 'Working', waiting: 'Waiting', blocked: 'Blocked', done: 'Done' }
const TAGS_HINT = { all: 'Every agent on the floor.', active: 'Working and waiting agents only.', off: 'No name tags on the floor.' }

const $ = (id) => document.getElementById(id)
let team = groupAgents([])
let demo = false
let selected = null
let office = null // only while the scene is available and Office is selected
let officeFailure = null
let mode = 'office'
let tab = null // 'settings', 'today', a status filter, or no overlay
let returnTo = null
let loaded = false
let activity = []
let activityId = 0

// Settings live in localStorage when the panel may use it, else for this session only.
const SETTINGS_KEY = 'hq.settings'
const MODE_KEY = 'hq.mode'
try {
  const savedMode = localStorage.getItem(MODE_KEY)
  if (['roster', 'mini'].includes(savedMode)) mode = savedMode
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
  celebrate: false,
}
const SWITCHES = ['city', 'saver', 'daylight', 'tree', 'weather', 'ticker', 'celebrate']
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
let rows = new Map()
const roster = $('roster')
const rosterSearch = $('roster-search')
const wingPicker = $('roster-wing')
const filters = [...$('counts').querySelectorAll('[data-filter]')]
const tour = $('attention-tour')
const rosterList = $('roster-list')
const rosterSummary = $('roster-summary-text')
const rosterClear = $('roster-clear')
const emptyRoster = Object.assign(document.createElement('div'), { className: 'empty' })
const sourceOf = (agent) => demo ? 'Demo' : agent.server || 'Local Orca'
const locationOf = (agent) => [agent.workspace, agent.label, sourceOf(agent)].filter(Boolean).join(' · ')
const stateOf = (agent) => {
  const state = STATE_TEXT[agent.state]
  if (agent.stale) return `Last seen: ${state}`
  if (agent.statusAt === null) return state
  if (!agent.server) return `${state} · ${elapsedState(agent.since)}`
  return `${state} · updated ${new Date(agent.since).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}
const makeRow = (key) => {
  const el = document.createElement('div')
  el.className = 'agent'
  el.innerHTML = `<button type="button" class="row"><span class="row-project"></span><strong class="name"></strong><span class="sub"></span><span class="row-status"></span></button><button type="button" class="open-orca">Open in Orca</button>`
  const [select, open] = el.children
  const [project, name, sub, status] = select.children
  select.onclick = () => {
    const opener = activeFilter()
    choose(fullRoster() && key === selected ? null : key)
    if (selected && !fullRoster()) {
      returnTo = opener
      detailClose.focus()
    }
  }
  open.onclick = () => openInOrca(key)
  return { el, select, open, project, name, sub, status }
}

const fullRoster = () => mode === 'roster' || officeFailure !== null
const activeFilter = () => filters.find((button) => button.dataset.filter === (tab ?? 'all'))
const visibleAgents = () => {
  const group = team[tab ?? 'all']
  const query = rosterSearch.value.trim().toLowerCase()
  const wing = wingPicker.value
  if (!query && !wing) return group
  return group.filter((a) => (!wing || a.workspace === wing) &&
    (!query || [a.title, a.label, a.workspace, a.branch, a.server].some((text) => text?.toLowerCase().includes(query))))
}
// The workspaces in the wing picker, rebuilt only when the set changes so an open picker stays put.
const clearFilters = () => {
  rosterSearch.value = ''
  if (wingPicker.value) {
    wingPicker.value = ''
    office?.setOptions({ wing: null })
  }
}
let wingsShown = ''
const renderWings = () => {
  const currentWing = wingPicker.value
  const wings = [...new Set(team.all.map((a) => a.workspace).filter(Boolean))]
  if (currentWing && !wings.includes(currentWing)) wings.push(currentWing)
  wings.sort((a, b) => a.localeCompare(b))
  const shown = wings.join('\n')
  if (shown !== wingsShown) {
    wingsShown = shown
    wingPicker.replaceChildren(new Option('All workspaces', ''), ...wings.map((wing) => new Option(wing, wing)))
  }
  wingPicker.value = currentWing ?? ''
}
const renderRoster = () => {
  const shown = visibleAgents()
  const narrowed = rosterSearch.value || wingPicker.value
  rosterClear.hidden = !narrowed
  const count = `${shown.length} ${shown.length === 1 ? 'agent' : 'agents'}`
  setText(rosterSummary, narrowed ? `${shown.length} of ${team[tab ?? 'all'].length} agents` :
    tab === 'needs' && shown.length ? `${count} · oldest first` : count)

  const focused = rosterList.contains(document.activeElement) ? document.activeElement : null
  const previous = focused?.closest('.agent')
  const index = previous ? [...rosterList.children].indexOf(previous) : -1
  const next = new Map()
  let at = rosterList.firstChild
  for (const agent of shown) {
    const row = rows.get(agent.key) ?? makeRow(agent.key)
    next.set(agent.key, row)
    row.select.classList.toggle('selected', agent.key === selected)
    setText(row.name, agent.title)
    const desk = office?.deskOf(agent.key)
    const location = locationOf(agent)
    setText(row.project, agent.workspace || '')
    setText(row.sub, [agent.label, agent.branch, sourceOf(agent), desk && `Desk ${desk}`].filter(Boolean).join(' · '))
    row.status.className = agent.stale ? 'row-status' : `row-status ${agent.state}`
    setText(row.status, stateOf(agent))
    row.open.hidden = !canOpenInOrca(agent)
    setOpenState(row.open, agent.key)
    row.open.setAttribute('aria-label', `${row.open.textContent}: ${agent.title}, ${location}`)
    if (at === row.el) at = at.nextSibling
    else rosterList.insertBefore(row.el, at)
  }
  rows = next
  while (at) {
    const nextSibling = at.nextSibling
    at.remove()
    at = nextSibling
  }
  if (!shown.length) {
    emptyRoster.textContent = narrowed ? 'No agents match these filters.' :
      team.incomplete ? 'No matches from connected workspaces.' :
      tab === 'needs' ? 'Nobody needs you right now.' : !team.all.length ? 'No agents running.' : 'No agents in this state.'
    rosterList.append(emptyRoster)
  }
  if (focused?.isConnected && !focused.hidden) {
    if (document.activeElement !== focused) focused.focus({ preventScroll: true })
  } else if (focused) {
    const nearest = previous?.isConnected ? previous : rosterList.children[Math.min(index, shown.length - 1)]
    ;(nearest?.querySelector('.row') ?? activeFilter()).focus()
  }
}

const detail = $('detail')
detail.innerHTML = `<button type="button" class="close" title="Close agent details" aria-label="Close agent details">×</button><div class="title"></div><div class="meta"></div><div class="meta"><i aria-hidden="true"></i><span></span></div><button type="button" class="open-orca" hidden>Open in Orca</button><button type="button" class="back">Back to floor</button> <button type="button" id="customize-agent" aria-haspopup="dialog">Customize</button>`
const profiles = new Map()
try {
  for (const [id, value] of JSON.parse(localStorage.getItem('hq.styles') || '[]')) {
    if (typeof id === 'string') profiles.set(id, profile(value))
  }
} catch {}
let rawTeam = team
const styledTeam = () => {
  if (!profiles.size) return rawTeam
  // Preserve the live roster's original desk order (All is sorted by urgency).
  const agents = [...rawTeam.live, ...rawTeam.offline].map((agent) => {
    const style = profiles.get(profileId(agent, demo))
    return style ? { ...agent, style, label: style.nickname || agent.label } : agent
  })
  return { ...groupAgents(agents), incomplete: rawTeam.incomplete }
}
const editor = $('customize')
const styleForm = $('style-form')
let editing
$('customize-agent').onclick = () => {
  const agent = team.live.find((a) => a.key === selected)
  if (!agent) return
  editing = profileId(agent, demo)
  setText($('style-storage'), agent.server != null ? 'Paired agent · this panel session only.' : 'Stored locally when available.')
  for (const [key, value] of Object.entries(agent.style ?? profile())) styleForm.elements[key].value = value
  editor.showModal()
}
styleForm.onsubmit = (event) => {
  if (event.submitter?.value !== 'save' || !editing) return
  const value = profile(Object.fromEntries(new FormData(styleForm)))
  profiles.delete(editing)
  if (Object.values(value).some(Boolean)) profiles.set(editing, value)
  while (profiles.size > 200) profiles.delete(profiles.keys().next().value)
  try { localStorage.setItem('hq.styles', savedProfiles(profiles)) } catch {}
  team = styledTeam()
  office?.setAgents(team)
  render()
}
setupPhoto((g, angle, stats) => {
  office.photograph(g, angle)
  return photoCaption(team, demo, stats)
})
const detailClose = detail.querySelector('.close')
const detailBack = detail.querySelector('.back')
const closeDetail = () => {
  const target = returnTo ?? rows.get(selected)?.select
  choose(null)
  if (target?.isConnected) target.focus()
  else if (fullRoster()) rosterSearch.focus()
}
detailClose.onclick = detailBack.onclick = closeDetail
const openButton = detail.querySelector('.open-orca')
const canOpenInOrca = (agent) => canOpenAgent(agent, orca.api)
const opening = new Set()
let failed = null
const setOpenState = (button, key) => {
  button.setAttribute('aria-disabled', String(opening.has(key)))
  setText(button, opening.has(key) ? 'Opening…' : failed === key ? 'Retry open' : 'Open in Orca')
}
const openInOrca = async (key) => {
  const agent = team.live.find((a) => a.key === key)
  if (opening.has(key) || !canOpenInOrca(agent)) return
  opening.add(key)
  failed = null
  render()
  let opened = false
  try {
    opened = await openAgentInOrca(agent, (name, input) => orca.plugin.request(name, input), orca.api)
  } catch (error) {
    console.warn(`[hq] could not open the agent in Orca (${error?.code ?? error})`)
  }
  opening.delete(key)
  if (!opened) failed = key
  render()
}
openButton.onclick = () => openInOrca(selected)
const renderDetail = () => {
  detailBack.hidden = !office
  const live = team.live.find((agent) => agent.key === selected)
  $('customize-agent').hidden = !live || !profileId(live, demo)
  if (tab === 'settings' || tab === 'today' || (!fullRoster() && tab)) return detail.classList.remove('open')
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
  const agent = team.all.find((a) => a.key === selected)
  detail.classList.toggle('open', !!agent)
  if (!agent) return
  const [where, status] = detail.querySelectorAll('.meta')
  setText(detail.querySelector('.title'), agent.title)
  setText(where, [locationOf(agent), agent.branch].filter(Boolean).join(' · '))
  status.firstChild.className = agent.stale ? 'dot' : `dot ${agent.state}`
  setText(status.lastChild, stateOf(agent))
  setOpenState(openButton, agent.key)
  const canOpen = canOpenInOrca(agent)
  if (!canOpen && document.activeElement === openButton) detailClose.focus()
  openButton.hidden = !canOpen
}

const daily = createDaily({
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
})
setupWeekly(daily)
const dashboard = $('today')
const jump = $('daily-open')
const oldestWaiting = () => team.needs.find((agent) => agent.state === 'waiting' && canOpenInOrca(agent))
jump.onclick = () => {
  const agent = oldestWaiting()
  if (agent) void openInOrca(agent.key)
}
const renderDaily = () => {
  if (dashboard.hidden) return
  const { today, yesterday } = daily.read(Date.now())
  const next = oldestWaiting()
  setText($('daily-live'), `${demo ? 'Demo' : team.incomplete ? 'Incomplete roster' : 'Live'} · ${team.live.length} agent${team.live.length === 1 ? '' : 's'}`)
  setText($('daily-label'), demo ? 'Today’s totals · real agents only' : 'Today’s totals')
  const first = next ?? team.needs[0]
  const message = first ? `${stateOf(first)} · ${first.title} · ${first.workspace || first.label}`
    : team.incomplete ? 'No requests from connected sources.' : 'Nobody needs you right now.'
  setText($('daily-task'), message)
  if (!next && document.activeElement === jump) $('tab-attention').focus()
  jump.hidden = !next
  if (next) {
    setOpenState(jump, next.key)
    if (!opening.has(next.key) && failed !== next.key) setText(jump, 'Open oldest waiting')
  }
  for (const key of ['working', 'waiting', 'blocked']) setText($(`daily-${key}`), duration(today[key]))
  setText($('daily-done'), String(today.done))
  setText($('daily-summary'), today.requests === 1 ? '1 change to Waiting or Blocked today.' : `${today.requests} changes to Waiting or Blocked today.`)
  setText($('daily-prior'), yesterday ? `Yesterday: ${recap(yesterday)}` : '')
  setText($('daily-note'), 'Estimated from visible panel updates. Agent times add up. Demo activity is excluded.')
}
const render = () => {
  const full = fullRoster()
  const settingsOpen = tab === 'settings'
  $('preview').hidden = !loaded || (!demo && !canPreview(team))
  setText($('preview-message'), demo
    ? `Demo · ${team.all.length} sample agents. ${office ? 'Try Camera Tour or select a desk.' : 'Select Need you to see who’s waiting or blocked.'}`
    : 'Start an agent in Orca to see it here, or explore with sample agents.')
  setText($('preview-toggle'), demo ? 'Exit demo' : 'Explore demo')
  $('take-photo').hidden = !office || !loaded || full
  const mini = mode === 'mini' && !full
  document.body.classList.toggle('mini-mode', mini)
  $('mode-mini').setAttribute('aria-pressed', String(mode === 'mini'))
  $('tab-today').hidden = mini
  $('tab-today').setAttribute('aria-expanded', String(tab === 'today'))
  if (mini && dashboard.parentElement !== document.body) document.body.append(dashboard)
  if (!mini && dashboard.parentElement === document.body) ticker.before(dashboard)
  dashboard.hidden = !loaded || (mini ? Boolean(tab) : tab !== 'today')
  renderDaily()
  roster.hidden = !loaded || settingsOpen || tab === 'today' || (!full && !tab)
  document.body.classList.toggle('roster-mode', full)
  $('mode-office').setAttribute('aria-pressed', String(mode === 'office'))
  $('mode-roster').setAttribute('aria-pressed', String(mode === 'roster'))
  document.body.classList.toggle('office-ready', !!office)
  $('office-location').hidden = full
  $('office').hidden = full
  $('backdrop').hidden = full
  $('tab-settings').setAttribute('aria-expanded', String(settingsOpen))
  $('settings').hidden = !settingsOpen
  $('counts').hidden = !loaded
  $('checking').hidden = loaded
  $('tab-attention').classList.toggle('pending', team.needs.length > 0)
  for (const button of filters) {
    const group = button.dataset.filter
    const size = team[group].length
    setText(button, group === 'all' ? 'All' : group === 'needs' ? `${size} need${size === 1 ? 's' : ''} you` : `${size} ${group}`)
    button.setAttribute('aria-pressed', String(!roster.hidden && group === (tab ?? 'all')))
  }
  const hideTour = !office || !team.needs.length
  if (hideTour && document.activeElement === tour) $('tab-attention').focus()
  tour.hidden = hideTour
  if (tab || full) inspect.hidden = true
  if (!roster.hidden) renderRoster()
  renderDetail()
}

const choose = (key, cinematic = false) => {
  returnTo = null
  selected = key
  if (!fullRoster() || tab === 'today') tab = null
  office?.select(team.offline.some((a) => a.key === key) ? null : key, cinematic)
  render()
}

for (const button of filters) {
  button.onclick = () => {
    const filter = button.dataset.filter
    const close = tab === filter && !rosterSearch.value && !wingPicker.value
    clearFilters()
    tab = close ? null : filter
    selected = null
    office?.select(null)
    render()
    if (!roster.hidden) (rosterList.querySelector('.row') ?? button).focus()
  }
}
tour.onclick = () => {
  const next = nextAttentionAgent(team.needs, selected)
  if (!next) return
  clearFilters()
  tab = null
  choose(next.key, true)
}
$('tab-today').onclick = () => {
  tab = tab === 'today' ? null : 'today'
  render()
}
$('tab-settings').onclick = () => {
  tab = tab === 'settings' ? null : 'settings'
  render()
}
addEventListener('pointerdown', (event) => {
  if (tab && !event.target.closest('header, dialog')) {
    tab = null
    render()
  }
})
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
rosterSearch.addEventListener('input', renderRoster)
wingPicker.onchange = () => {
  office?.setOptions({ wing: wingPicker.value || null })
  renderRoster()
}
rosterClear.onclick = () => {
  clearFilters()
  renderRoster()
  rosterSearch.focus()
}


// The activity ticker: the last few changes worth a glance, worked out by comparing each roster
// with the one before. The first roster is the starting point, not news.
const TICKER_SIZE = 3
const ticker = $('ticker')
const ticks = new Map() // activity id -> element
const noteActivity = (next) => {
  const before = new Map(team.all.map((a) => [a.key, a]))
  const live = new Map(next.live.map((a) => [a.key, a.state]))
  activity = activity.filter((item) => live.get(item.key) === item.state)
  const at = Date.now()
  for (const agent of next.live) {
    const prior = before.get(agent.key)
    // Losing coverage or regaining it is not an observed agent transition.
    if (prior?.stale) continue
    const was = prior?.state
    let what = null
    if (was === undefined) what = 'joined'
    else if (needsYou(agent.state) && !needsYou(was)) what = agent.state === 'blocked' ? 'is blocked' : 'needs you'
    else if (agent.state === 'done' && was !== 'done') what = 'finished'
    if (what) {
      const title = [agent.project || agent.workspace, agent.title].filter(Boolean).join(' · ')
      activity.unshift({ id: ++activityId, key: agent.key, title, what, state: agent.state, at })
    }
  }
  activity = activity.slice(0, TICKER_SIZE)
}
const renderTicker = () => {
  ticker.hidden = demo || !settings.ticker || !activity.length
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
        li.firstChild.onclick = () => choose(item.key)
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
  const { city, saver, tagLabel, breaks } = settings
  $('backdrop').classList.toggle('skyline-off', !city || mode === 'mini')
  document.body.classList.toggle('saver', saver || mode === 'mini')
  for (const { agent, tag } of PREVIEW) {
    const [main, sub] = tagText(agent, tagLabel)
    tag.set({ ...agent, main, sub })
  }
  $('breaks-hint').textContent = BREAKS_HINT[breaks]
  $('tags-hint').textContent = TAGS_HINT[settings.tags]
  renderTicker()
  const compact = mode === 'mini' ? { camera: 'overhead', city: false, saver: true, tags: 'off' } : {}
  office?.setOptions({ ...settings, ...compact, wing: wingPicker.value || null })
}

const { elements } = form
for (const key of Object.keys(CHOICES)) elements[key].value = settings[key]
for (const key of SWITCHES) elements[key].checked = settings[key]
applyOptions()
// The worker sends the notifications, so its switch lives in the plugin's storage, where the
// worker reads it; absent means on.
const alertKeys = ['blockedOnly', 'quiet', 'private', 'remind']
const notificationFields = ['notify', ...alertKeys]
const enableAlerts = () => {
  elements.notify.disabled = false
  for (const key of alertKeys) elements[key].disabled = !elements.notify.checked
}
for (const key of notificationFields) elements[key].disabled = true
Promise.all([orca.storage.get('notify'), orca.storage.get('alerts')]).then(([enabled, alerts]) => {
  elements.notify.checked = enabled !== false
  for (const key of alertKeys) elements[key].checked = alerts?.[key] === true
  enableAlerts()
}).catch(() => setText($('alert-error'), 'Could not load notification settings. Reopen HQ to retry.'))
const saveAlert = async (input) => {
  for (const key of notificationFields) elements[key].disabled = true
  try {
    if (input.name === 'notify') await orca.storage.set('notify', input.checked)
    else await orca.storage.set('alerts', Object.fromEntries(alertKeys.map((key) => [key, elements[key].checked])))
    setText($('alert-error'), '')
  } catch {
    input.checked = !input.checked
    setText($('alert-error'), 'Notification change not saved. Try again.')
  } finally { enableAlerts() }
}
form.addEventListener('change', (event) => {
  if (event.target.name === 'hub') {
    settings.hub = event.target.value
    saveSettings()
    showHub()
    return void syncHub()
  }
  if (notificationFields.includes(event.target.name)) return void saveAlert(event.target)
  for (const key of Object.keys(CHOICES)) settings[key] = elements[key].value
  for (const key of SWITCHES) settings[key] = elements[key].checked
  saveSettings()
  applyOptions()
  render()
})

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
  if (tab === 'settings' || tab === 'today') {
    const opener = $(`tab-${tab}`)
    tab = null
    render()
    opener.focus()
  } else if (selected) closeDetail()
  else if (tab) {
    const opener = activeFilter()
    tab = null
    render()
    opener.focus()
  }
})
// Keep elapsed times current without replacing a focused queue control.
setInterval(() => {
  renderDaily()
  if (selected) renderDetail()
  if (!roster.hidden) {
    for (const agent of visibleAgents()) setText(rows.get(agent.key).status, stateOf(agent))
  }
}, 30000)

const renderSourceHealth = (sources) => {
  const unavailable = sources.filter((s) => s.stale).map((s) => {
    const label = s.kind === 'workspace' ? `Workspace “${s.label || s.id}”`
      : s.kind === 'server' ? `Paired host “${s.label || s.id}”` : s.label
    return Number.isFinite(s.updatedAt) ? `${label} (last updated ${new Date(s.updatedAt).toLocaleString()})` : label
  })
  const message = unavailable.length ? `Not live: ${unavailable.join(', ')}.` : ''
  const fallback = sources.some((s) => s.kind === 'focused' && !s.stale) ? ' Using focused workspace fallback.' : ''
  setText($('source-health'), (message + fallback).trim())
}

// The office places everyone on its first sync, so it must not sync before the roster loads.
const showTeam = (next, sources, switching = false) => {
  rawTeam = next
  team = styledTeam()
  if (editor.open && !team.live.some((a) => profileId(a, demo) === editing)) editor.close()
  if (switching) $('photo').close()
  loaded = true
  renderSourceHealth(sources)
  renderWings()
  renderTicker()
  if (selected && selected !== 'you' && !team.all.some((a) => a.key === selected)) {
    if (detail.contains(document.activeElement)) closeDetail()
    else choose(null)
  }
  office?.setAgents(team, switching)
  if (team.offline.some((a) => a.key === selected)) office?.select(null)
  render()
}

const switchPreview = (enabled, next, sources) => {
  demo = enabled
  clearFilters()
  if (tab !== 'settings') tab = null
  selected = returnTo = null
  inspect.hidden = true
  office?.select(null)
  showTeam(next, sources, true)
}

$('preview-toggle').onclick = () => {
  if (!loaded || (!demo && !canPreview(team))) return
  switchPreview(!demo, groupAgents(demo ? [] : demoAgents()), [])
}

document.addEventListener('visibilitychange', () => daily.pause())
let celebrationTimer
watchAgents((agents, sources = []) => {
  const next = groupAgents(agents, sources)
  if (!document.hidden) {
    const now = Date.now()
    const before = { ...daily.read(now).today }
    daily.observe(next, now)
    const count = milestone(before, daily.read(now).today)
    if (count && settings.celebrate && !demo) {
      clearTimeout(celebrationTimer)
      setText($('milestone'), `✦ Team milestone · ${count} changes to Done today`)
      celebrationTimer = setTimeout(() => setText($('milestone'), ''), 4500)
    }
  }
  if (demo) {
    if (canPreview(next)) return
    const hadFocus = document.querySelector('header').contains(document.activeElement)
    switchPreview(false, next, sources)
    if (hadFocus && document.activeElement === document.body) $('tab-attention').focus()
    return
  }
  if (loaded) noteActivity(next)
  showTeam(next, sources)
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
    if (loaded) scene.setAgents(team)
    scene.select(team.offline.some((a) => a.key === selected) ? null : selected)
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
  tab = null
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
  if (mode !== 'roster') lifecycle.setVisible(true)
  applyOptions()
}
$('mode-office').onclick = () => setMode('office')
$('mode-roster').onclick = () => setMode('roster')
$('mode-mini').onclick = () => setMode('mini')
render()
lifecycle.setVisible(mode !== 'roster')
