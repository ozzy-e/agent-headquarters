// Name tags: one pill per agent, used over the office and in the Settings preview.
//
// createTag() returns { el, set(view) }. `view` is { state, kind, label, main, sub, title }:
//   state     'working' | 'waiting' | 'blocked' | 'done'
//   kind      agent kind ('claude', 'codex', …), which picks the avatar's colour
//   label     the agent's name ('Claude Code'), whose initial is the avatar
//   main/sub  the pill's text (see tagText)
//   title     the task, shown under the name when the tag is selected
// set() touches the DOM only for what changed.

// Only states that ask something of you get a word; working agents get typing dots, and finished
// agents just their name.
const STATUS = { waiting: 'Needs you', blocked: 'Blocked' }
const MARKS = { waiting: '!', blocked: '×', done: '✓' }

// A steady colour per agent kind, so the same tool reads the same everywhere.
const HUES = { claude: 18, codex: 190, gemini: 215, omp: 265, opencode: 155, opencode2: 155, cursor: 235, copilot: 290, droid: 125, grok: 0, kimi: 330, you: 42 }
export const hueOf = (kind) => HUES[kind] ?? [...kind].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
const projectHueOf = (workspace) => [...(workspace || '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 23)

// The workspace breadcrumb can end in a worktree name shared by unrelated projects.
export function tagText(agent, mode) {
  const { label, title } = agent
  const project = agent.project || agent.workspace || ''
  const [main, sub] = mode === 'task' ? [title, [project, label].filter(Boolean).join(' · ')]
    : mode === 'project' ? [project || label, label]
    : [label || title, project]
  return [main, sub && sub !== main ? sub : '']
}

const span = (className) => Object.assign(document.createElement('span'), { className })

export function createTag() {
  const el = document.createElement('div')
  el.className = 'tag'
  const avatar = span('tag-avatar')
  const text = span('tag-text')
  const line = span('tag-line')
  const main = span('tag-main')
  const sub = span('tag-sub')
  const title = span('tag-title')
  line.append(main, sub)
  text.append(line, title)
  const status = span('tag-status')
  const mark = document.createElement('i')
  mark.className = 'tag-mark'
  const dots = span('tag-dots')
  dots.append(document.createElement('i'), document.createElement('i'), document.createElement('i'))
  const word = document.createElement('b')
  status.append(mark, dots, word)
  el.append(span('tag-project'), avatar, text, status, span('tag-stem'))

  let last = {}
  const set = (view) => {
    const changed = (key) => view[key] !== last[key]
    if (changed('ceo')) el.classList.toggle('ceo', Boolean(view.ceo))
    if (changed('state')) {
      el.dataset.state = view.state
      mark.textContent = MARKS[view.state] ?? ''
    }
    if (changed('project') || changed('workspace') || changed('kind') || changed('label')) {
      avatar.textContent = (view.label || view.kind || '?').trim().charAt(0).toUpperCase()
      el.style.setProperty('--hue', hueOf(view.kind ?? ''))
      el.style.setProperty('--project-hue', projectHueOf(view.project || view.workspace || view.label || ''))
    }
    if (changed('main')) main.textContent = view.main
    if (changed('sub')) sub.textContent = view.sub
    if (changed('title')) title.textContent = view.title ?? ''
    if (changed('state') || changed('main') || changed('sub')) {
      const label = STATUS[view.state] ?? ''
      word.textContent = label
      el.setAttribute('aria-label', [view.main, view.sub, view.state === 'working' ? 'working' : view.state === 'done' ? 'done' : label].filter(Boolean).join(', '))
    }
    last = { ...view }
  }
  return { el, set }
}
