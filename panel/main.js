import { watchAgents } from './agents.js'
import { createOffice } from './office.js'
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
}
const settings = {
  hub: DEFAULT_HUB,
  tags: 'all',
  tagLabel: 'agent',
  breaks: 'relax',
  camera: 'auto',
  city: true,
  saver: false,
}
const saveSettings = () => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {}
}
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
  for (const key of ['city', 'saver']) {
    if (typeof saved?.[key] === 'boolean') settings[key] = saved[key]
  }
  for (const [key, values] of Object.entries(CHOICES)) {
    if (values.includes(saved?.[key])) settings[key] = saved[key]
  }
  if (hubById(saved?.hub)) settings.hub = saved.hub
} catch {}

const render = () => {
  const sorted = [...agents].sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.since - a.since)
  const count = (states) => agents.filter((a) => states.includes(a.state)).length
  const needs = count(['waiting', 'blocked'])
  $('counts').innerHTML =
    `<span class="working-count"><i class="dot working" aria-hidden="true"></i>${count(['working'])} working</span>` +
    (needs ? `<span><i class="dot waiting"></i>${needs} need you</span>` : '') +
    `<span><i class="dot"></i>${count(['done'])} done</span>`

  for (const [name, id] of [['agents', 'tab-agents'], ['settings', 'tab-settings']]) $(id).setAttribute('aria-expanded', String(tab === name))
  $('roster').hidden = tab !== 'agents'
  $('settings').hidden = tab !== 'settings'
  $('roster').replaceChildren(
    ...(sorted.length
      ? sorted.map((agent) => {
          const row = document.createElement('button')
          row.className = 'row' + (agent.key === selected ? ' selected' : '')
          row.type = 'button'
          const desk = office?.deskOf(agent.key)
          const status = agent.state === 'blocked' ? 'Blocked' : STATE_TEXT[agent.state]
          row.innerHTML = `<i class="dot ${agent.state}" aria-hidden="true"></i><span class="name"></span><span class="row-status ${agent.state}">${status}</span><span class="sub"></span><span class="desk">${desk ? `Desk ${desk}` : 'No desk'}</span>`
          row.querySelector('.name').textContent = agent.title
          row.querySelector('.sub').textContent = [agent.label, agent.workspace].filter(Boolean).join(' · ')
          row.onclick = () => choose(agent.key === selected ? null : agent.key)
          return row
        })
      : [Object.assign(document.createElement('div'), { className: 'empty', textContent: 'No agents running. The desks are ready.' })]),
  )

  const agent = agents.find((a) => a.key === selected)
  const detail = $('detail')
  detail.classList.toggle('open', !!agent)
  if (!agent) return detail.replaceChildren()
  detail.innerHTML = `<button title="Close agent details" aria-label="Close agent details">×</button><div class="title"></div><div class="meta"></div><div class="meta"></div>`
  detail.querySelector('.title').textContent = agent.title
  const [where, status] = detail.querySelectorAll('.meta')
  where.textContent = [agent.label, agent.workspace, agent.branch].filter(Boolean).join(' · ')
  status.innerHTML = `<i class="dot ${agent.state}"></i>${STATE_TEXT[agent.state]} · ${since(agent.since)}`
  detail.querySelector('button').onclick = () => choose(null)
}

const since = (at) => {
  const minutes = Math.round((Date.now() - at) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `for ${minutes} min`
  const hours = Math.round(minutes / 60)
  return hours < 24 ? `for ${hours} h` : `for ${Math.round(hours / 24)} d`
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

const form = $('settings')
const hubPicker = $('hubs')
const hubDetails = $('hub-details')
let activeHub = hubById(DEFAULT_HUB)
for (const hub of HUBS) {
  const tile = document.createElement('label')
  tile.className = 'hub'
  tile.style.setProperty('--sky', `url("${hub.skyline ?? './assets/sky/dumbo_washington_street.jpg'}")`)
  tile.innerHTML = `<input type="radio" name="hub" /><b></b><small></small>`
  tile.querySelector('input').value = hub.id
  tile.querySelector('b').textContent = hub.shortName
  tile.querySelector('small').textContent = hub.region
  hubPicker.append(tile)
}
const showHub = (hub) => {
  form.elements.hub.value = hub.id
  hubDetails.textContent = `${hub.shortName} is known for ${hub.knownFor}.`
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
    const backdrop = $('hub-backdrop')
    if (hub.skyline) backdrop.src = hub.skyline
    else backdrop.removeAttribute('src')
    backdrop.hidden = !hub.skyline
    $('nyc-backdrop').toggleAttribute('hidden', !!hub.skyline)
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
  const { camera, city, tags, tagLabel, breaks, saver } = settings
  $('backdrop').classList.toggle('skyline-off', !city)
  for (const { agent, tag } of PREVIEW) {
    const [main, sub] = tagText(agent, tagLabel)
    tag.set({ ...agent, main, sub })
  }
  $('breaks-hint').textContent = BREAKS_HINT[breaks]
  office?.setOptions({ camera, city, tags, tagLabel, breaks, saver })
}

const { elements } = form
for (const key of Object.keys(CHOICES)) elements[key].value = settings[key]
elements.city.checked = settings.city
elements.saver.checked = settings.saver
applyOptions()
form.addEventListener('change', (event) => {
  if (event.target.name === 'hub') return switchHub(hubById(event.target.value))
  for (const key of Object.keys(CHOICES)) settings[key] = elements[key].value
  settings.city = elements.city.checked
  settings.saver = elements.saver.checked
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
setInterval(() => selected && render(), 30000)

// The office places everyone on its first sync, so it must not sync before the roster loads.
let loaded = false
watchAgents((next) => {
  agents = next
  loaded = true
  if (selected && !agents.some((a) => a.key === selected)) choose(null)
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
  $('status').textContent = `The office could not open: ${error?.message ?? error}`
  console.error('[hq]', error)
}
