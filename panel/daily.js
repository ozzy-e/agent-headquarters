// Keep only two local calendar days of aggregate counters, never agent identifiers or tasks.
const day = (at) => new Date(at).toDateString()
const empty = (date) => ({ date, working: 0, waiting: 0, blocked: 0, done: 0, requests: 0 })
const valid = (row, date) => row?.date === date && ['working', 'waiting', 'blocked', 'done', 'requests']
  .every((field) => Number.isSafeInteger(row[field]) && row[field] >= 0)

export function createDaily(storage) {
  const key = 'hq.daily'
  let saved
  try { saved = JSON.parse(storage.getItem(key)) } catch {}
  let previous = null
  let lastAt = 0
  const read = (at) => {
    const date = day(at)
    const prior = new Date(at)
    prior.setDate(prior.getDate() - 1)
    if (valid(saved?.today, date)) {
      if (!valid(saved.yesterday, day(prior))) saved.yesterday = undefined
      return saved
    }
    const yesterday = [saved?.today, saved?.yesterday].find((row) => valid(row, day(prior)))
    saved = { today: empty(date), yesterday }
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
