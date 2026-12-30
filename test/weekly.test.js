import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDaily, calendarDay } from '../panel/daily.js'
import { weeklyReport, formatReport, reportLanguage } from '../panel/weekly.js'

const now = new Date(2026, 2, 10, 1)
const row = (ago) => ({ date: calendarDay(now, ago).toDateString(), working: 60000, waiting: 0, blocked: 0, done: 1, requests: 2 })
function store(data) {
  let value = JSON.stringify(data)
  return { getItem: () => value, setItem: (_, next) => { value = next } }
}

test('v0.9 totals survive upgrade, gaps and reloads without saving extra fields', () => {
  const storage = store({ today: { ...row(4), task: 'private' }, yesterday: row(5) })
  createDaily(storage).read(now)
  const data = createDaily(storage).read(now)
  assert.equal(data.yesterday, undefined)
  assert.deepEqual(data.history, [row(4), row(5)])
  assert.doesNotMatch(storage.getItem(), /private/)
  const report = weeklyReport(data, now)
  assert.equal(report.active, 2)
  assert.equal(report.days[6].row, undefined)
  assert.equal(report.totals.working, 120000)
  assert.equal(report.totals.requests, 4)
})

test('four disjoint calendar windows across DST, then oldest day expires on rollover', () => {
  const storage = store({ today: row(0), yesterday: row(1), history: Array.from({ length: 26 }, (_, i) => row(i + 2)) })
  const daily = createDaily(storage)
  const data = daily.read(now)
  const periods = [0, 1, 2, 3].map((offset) => weeklyReport(data, now, offset))
  assert.deepEqual(periods.map((report) => report.totals.done), [7, 7, 7, 7])
  assert.equal(new Set(periods.flatMap(({ days }) => days.map(({ date }) => date.toDateString()))).size, 28)
  assert.equal(periods[0].days[0].date.getDate(), 4)
  daily.read(calendarDay(now, -1))
  assert.equal(JSON.parse(storage.getItem()).history.at(-1).date, row(26).date)
  daily.read(calendarDay(now, -28))
  assert.deepEqual(JSON.parse(storage.getItem()).history, [])
})

test('levels count days with measured activity, not volume or merely opening HQ', () => {
  const data = createDaily().read(now)
  for (const [count, level] of [0, 1, 1, 2, 2, 3, 3, 4].entries()) {
    if (count === 1) data.today.requests = 500
    if (count === 2) data.yesterday = row(1)
    if (count > 2) data.history.push(row(count - 1))
    const report = weeklyReport(data, now)
    assert.equal(report.level, level)
    assert.equal(report.next, [1, 3, 5, 7][level])
  }
})

test('bad counters and duplicates never inflate history', () => {
  const data = createDaily(store({ history: [row(2), row(2), { ...row(3), done: -1 }, null, row(28)] })).read(now)
  assert.deepEqual(data.history, [row(2)])
})

test('localized summaries use aggregate fields only and fall back to English', () => {
  const report = weeklyReport({ today: { ...row(0), title: 'secret', waiting: 500 } }, now)
  assert.equal(reportLanguage('pt-BR'), 'pt')
  assert.equal(reportLanguage('zh'), 'en')
  for (const locale of ['en', 'de', 'fr', 'ja', 'es', 'pt-BR']) {
    const { summary, totals } = formatReport(report, locale)
    assert.doesNotMatch(summary, /secret|undefined|NaN/)
    assert.match(totals[1], /^<1/)
    assert.match(summary, /1\/7/)
  }
  assert.match(formatReport(report, 'es').summary, /Resumen semanal/)
})
