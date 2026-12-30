// Panel roster keys like local:1 are recycled after restart. Never persist those as identities.
export function profileId(agent, demo) {
  if (demo) return `demo/${agent.key}`
  if (agent.server != null) return `paired/${agent.key}`
  if (agent.terminalId) return `terminal/${agent.terminalId}`
  if (agent.sessionId) return `session/${agent.sessionId}`
  return null
}

// Paired IDs can contain a task title when the remote host has no pane ID.
export function savedProfiles(profiles) {
  return JSON.stringify([...profiles].filter(([id]) => !id.startsWith('paired/')))
}

export function withHiddenScreens(desks, interior, render) {
  const show = (visible) => {
    for (const desk of desks) desk.setScreenVisible(visible)
    interior?.setBoardsVisible(visible)
  }
  try {
    show(false)
    render()
  } finally {
    show(true)
  }
}

export function profile(value) {
  const choice = (key, allowed) => allowed.includes(value?.[key]) ? value[key] : ''
  return {
    nickname: typeof value?.nickname === 'string' ? value.nickname.trim().slice(0, 24) : '',
    model: choice('model', ['1', '2', '3', '4', '5', '6', '7', '8']),
    hue: choice('hue', ['10', '45', '155', '210', '275', '330']),
    prop: choice('prop', ['0', '1', '2']),
    personality: choice('personality', ['calm', 'lively']),
  }
}

export function photoCaption(team, demo, stats) {
  const parts = demo ? ['Demo'] : team.incomplete ? ['Incomplete roster'] : []
  if (stats) parts.push(`${team.live.length} ${demo ? 'sample' : 'live'} · ${team.working.length} working · ${team.needs.length} need you · ${team.done.length} done`)
  return parts.join('   /   ')
}

export function milestone(before, after) {
  const count = Math.floor(after.done / 5) * 5
  return before.date === after.date && before.done < count ? count : 0
}

export function setupPhoto(capture) {
  const dialog = document.getElementById('photo')
  const canvas = dialog.querySelector('canvas')
  const status = dialog.querySelector('[role=status]')
  const copy = document.getElementById('copy-photo')
  const save = document.getElementById('save-photo')
  const stats = document.getElementById('photo-stats')
  const brand = document.getElementById('photo-brand')
  const angle = document.getElementById('photo-angle')
  let url, blob, revision = 0
  function clear() {
    revision++
    if (url) URL.revokeObjectURL(url)
    url = blob = null
    save.removeAttribute('href')
    copy.disabled = true
    canvas.width = 1600
  }
  function render() {
    clear()
    const frame = revision
    status.textContent = 'Preparing photo…'
    try {
      const g = canvas.getContext('2d')
      const sky = g.createLinearGradient(0, 0, 0, canvas.height)
      sky.addColorStop(0, '#7387a6')
      sky.addColorStop(1, '#e9dcce')
      g.fillStyle = sky
      g.fillRect(0, 0, canvas.width, canvas.height)
      const caption = capture(g, angle.value, stats.checked)
      if (caption || brand.checked) {
        g.fillStyle = '#102038ed'
        g.fillRect(0, canvas.height - 74, canvas.width, 74)
        g.fillStyle = 'white'
        g.font = '500 28px system-ui'
        g.fillText(caption, 32, canvas.height - 27, 1030)
        if (brand.checked) {
          g.textAlign = 'right'
          g.fillText('Agent Headquarters for Orca', canvas.width - 32, canvas.height - 27)
        }
      }
      canvas.toBlob((png) => {
        if (revision !== frame) return
        if (!png) { status.textContent = 'Could not encode this photo.'; return }
        blob = png
        url = URL.createObjectURL(blob)
        save.href = url
        copy.disabled = !navigator.clipboard?.write || !window.ClipboardItem
        status.textContent = copy.disabled ? 'Clipboard unavailable. Save the PNG instead.' : '1600 × 1200 PNG · Names and tasks hidden'
      })
    } catch (error) {
      console.warn('[hq] photo failed', error)
      status.textContent = 'Could not capture the office. Reopen Office and try again.'
    }
  }
  copy.onclick = async () => {
    const frame = revision
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      if (frame === revision) status.textContent = 'Photo copied.'
    } catch {
      if (frame === revision) status.textContent = 'Clipboard access denied. Save the PNG instead.'
    }
  }
  dialog.onclose = clear
  dialog.onchange = render
  document.getElementById('retake').onclick = render
  document.getElementById('take-photo').onclick = () => {
    stats.checked = false
    dialog.showModal()
    render()
  }
}
