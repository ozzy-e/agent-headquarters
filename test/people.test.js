import { register } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AnimationClip, Group, Scene } from '../panel/vendor/three/three.webgpu.js'

// Node needs the same Three.js paths the panel gets from its HTML import map.
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    const base = ${JSON.stringify(new URL('../panel/vendor/three/', import.meta.url).href)}
    if (specifier === 'three' || specifier === 'three/webgpu') return next(base + 'three.webgpu.js', context)
    if (specifier.startsWith('three/addons/')) return next(base + specifier.slice('three/'.length), context)
    return next(specifier, context)
  }
`)}`)
const { createCast } = await import('../panel/people.js')

const floorAt = (x) => ({
  spots: [
    { x, z: 0, yaw: Math.PI / 2, group: 'pingpong' },
    { x: x + 3.6, z: 0, yaw: -Math.PI / 2, group: 'pingpong' },
  ],
})

test('idle agents keep opposite sides of the ping-pong table when changing floors', (t) => {
  t.mock.method(Math, 'random', () => 0)
  const scene = new Scene()
  const kit = {
    avatars: [{ name: 'staff', gender: 'm', scene: new Group() }],
    motion: { m: { stand_idle: new AnimationClip('stand_idle', 1, []) } },
    metrics: { m: {} },
  }
  const cast = createCast(scene, kit, floorAt(0))
  t.after(() => cast.dispose())
  const agents = ['a', 'b'].map((key) => ({ key, state: 'done' }))
  const positions = () => scene.children.map((root) => root.position.x)

  cast.sync(agents, true)
  assert.deepEqual(positions(), [0, 3.6])

  cast.changeFloor(floorAt(10), new Map(agents.map((agent) => [agent.key, agent])))
  assert.deepEqual(positions(), [10, 13.6])
  assert.equal(cast.games().length, 1)

  // An overflow agent must not take a spot already assigned during the switch.
  cast.sync([...agents, { key: 'c', state: 'done' }], false)
  assert.deepEqual(positions(), [10, 13.6])

  // An unreachable source is not a normal departure. No ghost player or reserved spot.
  cast.sync([agents[0]], false, [agents[1]])
  assert.deepEqual(positions(), [10])
  assert.equal(cast.games().length, 0)
  cast.sync(agents, true)
  assert.deepEqual(positions(), [10, 13.6])
  assert.equal(cast.games().length, 1)

  // Leaving the demo should release both players before the real team arrives.
  cast.clearAgents('you')
  assert.deepEqual(positions(), [])
  assert.equal(cast.games().length, 0)
})
