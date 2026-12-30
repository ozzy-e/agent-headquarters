// Use local calendar steps, not 24-hour offsets, across daylight-saving changes.
// Keep the v0.9 date keys so upgrades retain Today and Yesterday.
export function calendarDay(at, daysAgo) {
  const date = new Date(at)
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() - daysAgo)
  return date
}
const day = (at) => new Date(at).toDateString()
const empty = (date) => ({ date, working: 0, waiting: 0, blocked: 0, done: 0, requests: 0 })
export const counters = ['working', 'waiting', 'blocked', 'done', 'requests']
const valid = (row) => typeof row?.date === 'string' && counters.every((field) =>
  Number.isSafeInteger(row[field]) && row[field] >= 0)

export function createDaily(storage) {
  const key = 'hq.daily'
  let saved
  const days = new Map()
  try {
    const data = JSON.parse(storage.getItem(key))
    const history = Array.isArray(data?.history) ? data.history.slice(0, 26) : []
    for (const row of [...history, data?.yesterday, data?.today]) {
      if (!valid(row)) continue
      const clean = empty(row.date)
      for (const field of counters) clean[field] = row[field]
      days.set(row.date, clean)
    }
  } catch {}
  let previous = null
  let lastAt = 0
  const read = (at) => {
    const date = day(at)
    if (saved?.today.date === date) return saved
    const today = days.get(date) ?? empty(date)
    const yesterday = days.get(day(calendarDay(at, 1)))
    const history = []
    for (let i = 2; i < 28; i++) {
      const row = days.get(day(calendarDay(at, i)))
      if (row && counters.some((field) => row[field] > 0)) history.push(row)
    }
    days.clear()
    for (const row of [today, yesterday, ...history]) if (row) days.set(row.date, row)
    saved = { today, yesterday, history }
    // Prune expired counters even if the panel reopens in Demo without live updates.
    try { storage.setItem(key, JSON.stringify(saved)) } catch {}
    return saved
  }
  return {
    read,
    pause() { previous = null },
    observe(team, at) {
      const { today, yesterday } = read(at)
      const current = new Map(team.live.map((agent) => [agent.key, agent.state]))
      // Never bridge a suspended panel, a missing agent or a Not live interval. Only
      // credit time when both observations agree; transitions have unknown duration.
      if (previous && at >= lastAt && at - lastAt <= 90000) {
        const midnight = new Date(at).setHours(0, 0, 0, 0)
        for (const [id, state] of current) {
          const before = previous.get(id)
          if (!before) continue
          if (before === state) {
            if (state === 'done') continue
            today[state] += at - Math.max(midnight, lastAt)
            if (lastAt < midnight && yesterday) yesterday[state] += midnight - lastAt
          } else if (state === 'done') today.done++
          else if (state === 'waiting' || state === 'blocked') today.requests++
        }
      }
      previous = current
      lastAt = at
      try { storage.setItem(key, JSON.stringify(saved)) } catch {}
    },
  }
}

export function duration(ms) {
  const minutes = Math.floor(ms / 60000)
  if (!minutes) return ms > 0 ? '<1 min' : '0 min'
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

export function recap(row) {
  return `Done: ${row.done} · Waiting or Blocked: ${row.requests} · ${duration(row.working)} working · ${duration(row.waiting + row.blocked)} waiting or blocked`
}
