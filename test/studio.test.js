import { test } from 'node:test'
import assert from 'node:assert/strict'
import { milestone, photoCaption, profile, profileId, savedProfiles, withHiddenScreens } from '../panel/studio.js'
import { groupAgents } from '../panel/team.js'

test('photo captions use only live counts and always identify incomplete or demo rosters', () => {
  const team = groupAgents([
    { key: 'secret', label: 'Alice', title: 'Private task', workspace: 'Secret', state: 'blocked' },
    { key: 'old', state: 'done', stale: true },
  ])
  assert.equal(photoCaption(team, false, true), 'Incomplete roster   /   1 live · 0 working · 1 need you · 0 done')
  assert.equal(photoCaption(team, false, false), 'Incomplete roster')
  assert.equal(photoCaption(groupAgents([]), true, false), 'Demo')
  assert.equal(photoCaption(groupAgents([]), false, false), '')
})

test('desk screens and live boards are hidden during capture and restored even after failure', () => {
  const desks = [1, 2].map(() => ({ visible: true, setScreenVisible(value) { this.visible = value } }))
  const hub = { visible: true, setBoardsVisible(value) { this.visible = value } }
  assert.throws(() => withHiddenScreens(desks, hub, () => {
    assert.ok(desks.every((desk) => !desk.visible))
    assert.equal(hub.visible, false)
    throw new Error('renderer failed')
  }), /renderer failed/)
  assert.equal(hub.visible, true)
  assert.ok(desks.every((desk) => desk.visible))
  withHiddenScreens(desks, null, () => assert.ok(desks.every((desk) => !desk.visible)))
})

test('profiles follow stable IDs, not roster order, and never save paired title-based keys', () => {
  const a = { key: 'local:1', terminalId: 't1' }
  assert.equal(profileId(a), profileId({ ...a, key: 'local:2' }))
  assert.notEqual(profileId(a), profileId({ ...a, terminalId: 't2' }))
  assert.notEqual(profileId(a), profileId(a, true))
  assert.equal(profileId({ key: 'local:1' }), null)
  const paired = profileId({ server: 'remote', key: 'remote:secret task' })
  const saved = savedProfiles(new Map([[paired, profile({ nickname: 'Private' })], [profileId(a), profile({ nickname: 'Sky' })]]))
  assert.deepEqual(JSON.parse(saved), [['terminal/t1', profile({ nickname: 'Sky' })]])
})

test('profile storage only accepts supported styles and short nicknames', () => {
  assert.deepEqual(profile({ model: '99', hue: {}, personality: 'unknown', task: 'secret' }), profile())
  assert.equal(profile({ nickname: ' A '.repeat(20) }).nickname.length, 24)
  assert.equal(profile({ prop: '0' }).prop, '0')
})

test('milestones only fire on new multiples of five on the same day', () => {
  const today = (done) => ({ date: '2026-12-30', done })
  assert.equal(milestone(today(4), today(6)), 5)
  assert.equal(milestone(today(5), today(5)), 0)
  assert.equal(milestone(today(9), today(10)), 10)
  assert.equal(milestone({ date: 'yesterday', done: 0 }, today(5)), 0)
})
