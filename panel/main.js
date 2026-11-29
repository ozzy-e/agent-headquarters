import { watchAgents } from './agents.js'
import { createOffice } from './office.js'
import { graphicsReport } from './graphics-report.js'
import { DEFAULT_HUB, HUBS, hubById } from './hubs.js'
import { createTag, tagText } from './tags.js'

const STATE_TEXT = { working: 'Working', waiting: 'Needs you', blocked: 'Blocked, needs you', done: 'Done' }
const ORDER = { waiting: 0, blocked: 0, working: 1, done: 2 }

const $ = (id) => document.getElementById(id)
let agents = []
let selected = null
let office = null
let tab = null // 'agents' | 'settings' | null: which panel of the control bar is open

// Settings live in localStorage when the panel may use it, else for this session only.
const SETTINGS_KEY = 'hq.settings'
const CHOICES = {
  tags: ['all', 'active', 'off'],
  tagLabel: ['agent', 'task', 'project'],
  breaks: ['desk', 'relax', 'mingle'],
  camera: ['auto', 'isometric', 'overhead'],
  ceoAvatar: ['man', 'woman'],
}
const settings = {
  hub: DEFAULT_HUB,
  tags: 'all',
  tagLabel: 'agent',
  breaks: 'relax',
  camera: 'auto',
  ceoAvatar: 'man',
  city: true,
  saver: false,
  daylight: false,
  tree: false,
}
const SWITCHES = ['city', 'saver', 'daylight', 'tree']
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
// does not throw away the row or button that has keyboard focus. The roster is only touched while
// it is open.
const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text
}
const rows = new Map() // agent key -> { el, set(agent) }
const emptyRoster = Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No agents running. The desks are ready.' })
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
      dot.className = `dot ${agent.state}`
      status.className = `row-status ${agent.state}`
      setText(name, agent.title)
      setText(status, agent.state === 'blocked' ? 'Blocked' : STATE_TEXT[agent.state])
      setText(sub, [agent.label, agent.workspace].filter(Boolean).join(' · '))
      const number = office?.deskOf(key)
      setText(desk, number ? `Desk ${number}` : 'No desk')
    },
  }
}
const renderRoster = (sorted) => {
  const roster = $('roster')
  const live = new Set(sorted.map((a) => a.key))
  for (const [key, row] of rows) {
    if (live.has(key)) continue
    row.el.remove()
    rows.delete(key)
  }
  if (!sorted.length) return roster.replaceChildren(emptyRoster)
  emptyRoster.remove()
  // Moving a focused row out and back in blurs it; put the focus back where it was.
  const focused = roster.contains(document.activeElement) ? document.activeElement : null
  let at = roster.firstChild
  for (const agent of sorted) {
    let row = rows.get(agent.key)
    if (!row) rows.set(agent.key, (row = makeRow(agent.key)))
    row.set(agent)
    if (row.el === at) at = at.nextSibling
    else roster.insertBefore(row.el, at)
  }
  if (focused && document.activeElement !== focused && focused.isConnected) focused.focus({ preventScroll: true })
}

const detail = $('detail')
detail.innerHTML = `<button type="button" title="Close agent details" aria-label="Close agent details">×</button><div class="title"></div><div class="meta"></div><div class="meta"><i aria-hidden="true"></i><span></span></div>`
detail.querySelector('button').onclick = () => choose(null)
const renderDetail = () => {
  if (selected === 'you') {
    const [where, status] = detail.querySelectorAll('.meta')
    setText(detail.querySelector('.title'), 'You')
    setText(where, 'The CEO')
    status.firstChild.className = 'dot done'
    setText(status.lastChild, 'Keeping an eye on the office')
    detail.classList.add('open')
    return
  }
  const agent = agents.find((a) => a.key === selected)
  detail.classList.toggle('open', !!agent)
  if (!agent) return
  const [where, status] = detail.querySelectorAll('.meta')
  setText(detail.querySelector('.title'), agent.title)
  setText(where, [agent.label, agent.workspace, agent.branch].filter(Boolean).join(' · '))
  status.firstChild.className = `dot ${agent.state}`
  setText(status.lastChild, `${STATE_TEXT[agent.state]} · ${since(agent.since)}`)
}

// "N need you" is a button: each press selects the next agent that needs you, longest waiting
// first, so a glance at the bar and a click find who is stuck.
const nextNeedingYou = () => {
  const needing = agents.filter((a) => a.state === 'waiting' || a.state === 'blocked').sort((a, b) => a.since - b.since)
  const at = needing.findIndex((a) => a.key === selected)
  return needing[(at + 1) % needing.length]
}
$('counts').addEventListener('click', (e) => {
  if (!e.target.closest('.needs-count')) return
  const agent = nextNeedingYou()
  if (agent) choose(agent.key)
})
let countsHtml = ''
const render = () => {
  const count = (states) => agents.filter((a) => states.includes(a.state)).length
  const needs = count(['waiting', 'blocked'])
  const html =
    `<span class="working-count"><i class="dot working" aria-hidden="true"></i>${count(['working'])} working</span>` +
    (needs ? `<button type="button" class="needs-count" title="Show the next agent that needs you"><i class="dot waiting" aria-hidden="true"></i>${needs} need you</button>` : '') +
    `<span><i class="dot" aria-hidden="true"></i>${count(['done'])} done</span>`
  if (html !== countsHtml) {
    const refocus = document.activeElement?.classList.contains('needs-count')
    $('counts').innerHTML = countsHtml = html
    if (refocus) $('counts').querySelector('.needs-count')?.focus()
  }

  for (const [name, id] of [['agents', 'tab-agents'], ['settings', 'tab-settings']]) $(id).setAttribute('aria-expanded', String(tab === name))
  $('roster').hidden = tab !== 'agents'
  $('settings').hidden = tab !== 'settings'
  if (tab === 'agents') renderRoster([...agents].sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.since - a.since))
  renderDetail()
}

const since = (at) => {
  const minutes = Math.floor((Date.now() - at) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `for ${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `for ${hours} h` : `for ${Math.floor(hours / 24)} d`
}

const choose = (key) => {
  selected = key
  office?.select(key)
  // Keep the floor visible behind the detail card.
  if (key) tab = null
  render()
}

const openTab = (name) => {
  tab = tab === name ? null : name
  render()
}
$('tab-agents').onclick = () => openTab('agents')
$('tab-settings').onclick = () => openTab('settings')
// Arrow keys, Home and End move between roster rows; Enter or Space selects, as for any button.
$('roster').addEventListener('keydown', (e) => {
  const list = [...$('roster').querySelectorAll('.row')]
  const at = list.indexOf(document.activeElement)
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key]
  if (at < 0 || to === undefined) return
  e.preventDefault()
  list[Math.max(0, Math.min(list.length - 1, to))].focus()
})

const form = $('settings')
const hubPicker = $('hubs')
const hubDetails = $('hub-details')
let activeHub = hubById(DEFAULT_HUB)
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
const showHub = (hub) => {
  form.elements.hub.value = hub.id
  hubDetails.textContent = `${hub.shortName} is known for ${hub.knownFor}.`
  const backdrop = $('hub-backdrop')
  if (backdrop.getAttribute('src') !== hub.skyline) backdrop.src = hub.skyline
}
showHub(activeHub)

const switchHub = async (hub) => {
  if (hub.id === activeHub.id) return
  hubPicker.disabled = true
  hubDetails.textContent = `Moving to ${hub.shortName}…`
  try {
    await office.setHub(hub)
    activeHub = hub
    settings.hub = hub.id
    $('office-location').textContent = hub.shortName
    saveSettings()
  } catch (error) {
    console.error('[hq] hub switch failed', error)
  } finally {
    showHub(activeHub)
    hubPicker.disabled = false
  }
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
  const { camera, city, tags, tagLabel, breaks, saver, daylight, tree, ceoAvatar } = settings
  $('backdrop').classList.toggle('skyline-off', !city)
  document.body.classList.toggle('saver', saver)
  for (const { agent, tag } of PREVIEW) {
    const [main, sub] = tagText(agent, tagLabel)
    tag.set({ ...agent, main, sub })
  }
  $('breaks-hint').textContent = BREAKS_HINT[breaks]
  office?.setOptions({ camera, city, tags, tagLabel, breaks, saver, daylight, tree, ceoAvatar })
}

const { elements } = form
for (const key of Object.keys(CHOICES)) elements[key].value = settings[key]
for (const key of SWITCHES) elements[key].checked = settings[key]
applyOptions()
form.addEventListener('change', (event) => {
  if (event.target.name === 'hub') return switchHub(hubById(event.target.value))
  for (const key of Object.keys(CHOICES)) settings[key] = elements[key].value
  for (const key of SWITCHES) settings[key] = elements[key].checked
  saveSettings()
  applyOptions()
})

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return
  const opener = tab && $(`tab-${tab}`)
  tab = null
  choose(null)
  opener?.focus()
})
// Keep "for 3 min" honest while the panel is open.
setInterval(() => selected && renderDetail(), 30000)

// The office places everyone on its first sync, so it must not sync before the roster loads.
let loaded = false
watchAgents((next) => {
  agents = next
  loaded = true
  if (selected && selected !== 'you' && !agents.some((a) => a.key === selected)) choose(null)
  office?.setAgents(agents)
  render()
})
render()

try {
  office = await createOffice($('office'), { onPick: choose })
  applyOptions()
  if (loaded) office.setAgents(agents)
  await switchHub(hubById(settings.hub))
  hubPicker.disabled = false
  $('status').remove()
  render()
} catch (error) {
  // The roster, counts and settings keep working without the 3D scene.
  $('status').textContent = `The office could not open: ${error?.message ?? error}. The Agents tab still lists your team.`
  console.error('[hq]', error)
  // Say why, in the browser's words, so a report carries the cause.
  graphicsReport().then((report) => {
    console.warn(`[hq] graphics report\n${report}`)
    const pre = document.createElement('pre')
    pre.textContent = report
    pre.style.cssText = 'margin:10px 0 0;padding:8px 10px;max-width:92%;overflow:auto;white-space:pre-wrap;text-align:left;font:11px/1.4 ui-monospace,monospace;background:rgba(255,255,255,.7);border-radius:6px;user-select:text;pointer-events:auto'
    const status = $('status')
    status.style.gridAutoFlow = 'row'
    status.style.alignContent = 'center'
    status.append(pre)
  })
}
