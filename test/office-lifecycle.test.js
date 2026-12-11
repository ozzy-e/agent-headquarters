import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOfficeLifecycle } from '../panel/office-lifecycle.js'

const settle = () => new Promise((resolve) => setImmediate(resolve))
const scene = (events) => ({
  setActive: (active) => events.push(active ? 'resume' : 'pause'),
  dispose: () => events.push('dispose'),
})

test('Office is loaded only when selected, then is paused and reused', async () => {
  const events = []
  const office = scene(events)
  const lifecycle = createOfficeLifecycle({
    loadOffice: async () => (events.push('load'), office),
    onLoading: () => events.push('loading'),
    onReady: (ready) => { assert.equal(ready, office); events.push('sync') },
    onError: assert.fail,
  })
  lifecycle.setVisible(false)
  await settle()
  assert.deepEqual(events, [])
  lifecycle.setVisible(true)
  await settle()
  lifecycle.setVisible(false)
  lifecycle.setVisible(true)
  assert.deepEqual(events, ['loading', 'load', 'sync', 'resume', 'pause', 'sync', 'resume'])
})

test('a rapid return to Office waits for the cancelled build to dispose', async () => {
  const events = []
  const builds = []
  const lifecycle = createOfficeLifecycle({
    loadOffice: (signal) => new Promise((resolve) => builds.push({ signal, resolve })),
    onLoading: () => events.push('loading'),
    onReady: () => events.push('sync'),
    onError: assert.fail,
  })
  lifecycle.setVisible(true)
  lifecycle.setVisible(false)
  lifecycle.setVisible(true)
  assert.equal(builds.length, 1)
  assert.equal(builds[0].signal.aborted, true)
  builds[0].resolve(scene(events))
  await settle()
  assert.deepEqual(events, ['loading', 'dispose', 'loading'])
  assert.equal(builds.length, 2)
  assert.equal(builds[1].signal.aborted, false)
  builds[1].resolve(scene(events))
  await settle()
  assert.deepEqual(events, ['loading', 'dispose', 'loading', 'sync', 'resume'])
})

test('a stale failure cannot activate the graphics fallback in Roster', async () => {
  let fail
  const lifecycle = createOfficeLifecycle({
    loadOffice: () => new Promise((_, reject) => { fail = reject }),
    onLoading: () => {},
    onReady: assert.fail,
    onError: assert.fail,
  })
  lifecycle.setVisible(true)
  lifecycle.setVisible(false)
  fail(new Error('late graphics failure'))
  await settle()
})

test('a real initialization failure reports once and can retry', async () => {
  const events = []
  const error = new Error('graphics unavailable')
  let attempts = 0
  const lifecycle = createOfficeLifecycle({
    loadOffice: async () => {
      if (++attempts === 1) throw error
      return scene(events)
    },
    onLoading: () => events.push('loading'),
    onReady: () => events.push('sync'),
    onError: (failure) => { assert.equal(failure, error); events.push('report') },
  })
  lifecycle.setVisible(true)
  await settle()
  assert.deepEqual(events, ['loading', 'report'])
  await lifecycle.retry()
  assert.deepEqual(events, ['loading', 'report', 'loading', 'sync', 'resume'])
})
