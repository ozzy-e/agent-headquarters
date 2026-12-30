// The people in the office: one Rocketbox avatar per agent, driven by real motion capture.
//
// loadCast(gltf) loads the avatars and clips once. createCast(scene, kit, floor) then gives:
//   sync(agents, firstSync, offline)  agents: [{ key, state, desk, workspace }]. Each person sits at their
//                            desk while the agent works or needs you, and hangs out in the office's
//                            social places when it is done: sitting in a lounge, at a café table,
//                            or standing at the coffee bar or a game, now and then moving on to
//                            another. Agents without a desk (desk: null) hot-desk in those places
//                            whatever their state, while one is free. They linger briefly, then
//                            walk out when the agent goes away. On the first sync everyone is
//                            simply placed, so opening the panel is not a parade.
//   update(dt)               advance animation and walking
//   head(key)                world position of that person's head, or null
//   changeFloor(floor, roster) relocates the existing cast when an office plan changes
//   setWing(workspace)       show only one workspace, or everyone when null
//   setBreaks(style)         'desk' keeps finished agents at their desks; 'relax' or 'mingle'
//                            sends them to the social places, mingle moving around more
//   pick(raycaster)          key of the person under the ray, or null
//
// `floor` describes the office: { entrance, aisles: [x...], crossings: [z...], spots: [...] }.
// A spot is a social place: { x, z, yaw, group } to stand, or { sit, pelvis: Vector3, yaw,
// approach: Vector3, group } to sit. `group` is the hangout it belongs to.
// Avatars face +z at yaw 0; a desk seat is { pelvis: Vector3, yaw }.

import * as THREE from 'three/webgpu'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { hueOf } from './tags.js'

const AVATARS = [
  'Female_Adult_02',
  'Male_Adult_08',
  'Female_Adult_05',
  'Male_Adult_02',
  'Female_Adult_14',
  'Male_Adult_04',
  'Female_Adult_09',
  'Male_Adult_14',
]
const CEO_AVATARS = { man: 'Business_Male_01', woman: 'Business_Female_02' }
const CEO_MODELS = Object.values(CEO_AVATARS)
const CLIPS = [
  'sit_work',
  'sit_think',
  'sit_wait',
  'sit_look',
  'sit_yawn',
  'stand_idle',
  'walk',
  'sit_down',
  'stand_up',
]
const SEATED = {
  working: ['sit_work', 'sit_think'],
  waiting: ['sit_wait', 'sit_look', 'sit_think'],
  blocked: ['sit_think', 'sit_wait', 'sit_look'],
  done: ['sit_yawn', 'sit_look', 'sit_think'],
  executive: ['sit_look', 'sit_think'],
  social: ['sit_look', 'sit_think', 'sit_yawn'],
}
const GLOW = { working: 0x7aa2f7, waiting: 0xffad4d, blocked: 0xe86148, done: 0xaeb9c6 }
const CLOTHING = /shirt|jacket|top|dress|suit|pants|trouser|clothing/i
const UP = new THREE.Vector3(0, 1, 0)
const TURN_RATE = 7 // rad/s
// The captured walk is an easy stroll; play it this much faster and move to match, so people
// cross the floor at a purposeful but not hurried pace without their feet sliding.
const WALK_PACE = 1.5
// A person whose agent has gone stays this long before walking out, so a short session is not a
// dash in and straight back out.
const LEAVE_DELAY = 5000 // ms
const MOVING = new Set(['walking', 'aligning', 'sitting', 'rising', 'settling'])
const REDUCED_MOTION = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
// Lounge seats have backs and tables in front, so people do not use the desk's walk-in sit-down
// clip there: they stand in front of the seat and settle back onto it, and the reverse to leave.
const SETTLE_TIME = 0.8 // s
// What finished agents do. `stay`: ms at one hangout before they may move on, as [min, span];
// `move`: the chance they then go somewhere else; `join`: how much they prefer hangouts where
// someone already is.
const BREAKS = {
  desk: null, // stay at the desk
  relax: { stay: [40000, 70000], move: 0.6, join: 3 },
  mingle: { stay: [14000, 22000], move: 0.9, join: 6 },
}

export async function loadCast(gltf, ownRoot, signal) {
  const avatars = await Promise.all(
    [...AVATARS, ...CEO_MODELS].map(async (name) => {
      const { scene } = await gltf.loadAsync(`./assets/people/${name}.gltf`)
      ownRoot(scene)
      scene.traverse((o) => {
        if (!o.isMesh) return
        o.castShadow = true
        o.receiveShadow = true
        o.frustumCulled = false // skinned bounds do not follow the pose
        const m = o.material
        if (m.transparent) Object.assign(m, { transparent: false, alphaTest: 0.45, depthWrite: true })
      })
      return { name, gender: name.includes('Female') ? 'f' : 'm', scene }
    }),
  )
  const motion = {}
  for (const gender of ['m', 'f']) {
    signal.throwIfAborted()
    motion[gender] = Object.fromEntries(
      await Promise.all(
        CLIPS.map(async (id) => {
          const { animations, scene } = await gltf.loadAsync(`./assets/motion/${gender}_${id}.gltf`)
          ownRoot(scene)
          const clip = animations[0]
          clip.name = id
          return [id, clip]
        }),
      ),
    )
  }
  // Measure each rig's clips once: where the pelvis is at key moments, and how fast the walk is.
  // Clips also carry facial and nub bones the avatars do not have; drop those tracks. Keep every
  // node the avatar has: the biped root (Bip01) is not a bone but carries the root motion.
  signal.throwIfAborted()
  const metrics = {}
  for (const gender of ['m', 'f']) {
    const sample = avatars.find((a) => a.gender === gender)
    const nodes = new Set()
    sample.scene.traverse((o) => o.name && nodes.add(o.name))
    for (const clip of Object.values(motion[gender])) {
      clip.tracks = clip.tracks.filter((t) => nodes.has(t.name.slice(0, t.name.lastIndexOf('.'))))
    }
    metrics[gender] = measure(sample.scene, motion[gender])
  }
  return { avatars, motion, metrics }
}


function pelvisOf(root) {
  let pelvis = null
  root.traverse((o) => {
    if (!pelvis && o.isBone && /Pelvis$/.test(o.name)) pelvis = o
  })
  return pelvis
}
// The arm bones, left and right (`s`: +1 left, -1 right, as seen from the person), for gestures.
function armsOf(root) {
  const find = (re) => {
    let found = null
    root.traverse((o) => {
      if (!found && o.isBone && re.test(o.name)) found = o
    })
    return found
  }
  return [['L', 1], ['R', -1]]
    .map(([side, s]) => ({
      s,
      upper: find(new RegExp(`[ _]${side}[ _]UpperArm$`)),
      fore: find(new RegExp(`[ _]${side}[ _]Forearm$`)),
      hand: find(new RegExp(`[ _]${side}[ _]Hand$`)),
    }))
    .filter((arm) => arm.upper && arm.fore && arm.hand)
}

function headOf(root) {
  let head = null
  root.traverse((o) => {
    if (!head && o.isBone && /Head$/.test(o.name)) head = o
  })
  return head
}

function measure(template, clips) {
  const body = cloneSkinned(template)
  const pelvis = pelvisOf(body)
  const mixer = new THREE.AnimationMixer(body)
  const at = (clip, time) => {
    mixer.stopAllAction()
    const action = mixer.clipAction(clip)
    // Play once and clamp, so sampling at the clip's end does not wrap back to its start.
    action.reset().setLoop(THREE.LoopOnce, 1).play()
    action.clampWhenFinished = true
    mixer.setTime(time)
    body.updateMatrixWorld(true)
    const p = pelvis.getWorldPosition(new THREE.Vector3())
    action.stop()
    return p
  }
  const walkStart = at(clips.walk, 0)
  const walkEnd = at(clips.walk, clips.walk.duration)
  const walkSpeed = Math.hypot(walkEnd.x - walkStart.x, walkEnd.z - walkStart.z) / clips.walk.duration
  removeDrift(clips.walk, pelvis.parent.name)
  const result = {
    walkSpeed,
    walk: at(clips.walk, 0),
    seated: at(clips.sit_work, 0),
    standing: at(clips.stand_idle, 0),
    sitStart: at(clips.sit_down, 0),
    sitEnd: at(clips.sit_down, clips.sit_down.duration),
    standStart: at(clips.stand_up, 0),
    standEnd: at(clips.stand_up, clips.stand_up.duration),
  }
  mixer.stopAllAction()
  return result
}

// The walk cycle carries the root forward; take the straight-line drift out so the code moves
// the person and the cycle keeps only its bob and sway.
function removeDrift(clip, rootName) {
  const track = clip.tracks.find((t) => t.name === `${rootName}.position`)
  if (!track) return
  const { times, values } = track
  const n = times.length
  const span = times[n - 1] - times[0]
  for (let axis = 0; axis < 3; axis++) {
    const first = values[axis]
    const drift = values[(n - 1) * 3 + axis] - first
    for (let i = 0; i < n; i++) values[i * 3 + axis] -= (drift * (times[i] - times[0])) / span
  }
}

// ---------------------------------------------------------------------------------------------

export function createCast(scene, kit, floor) {
  const people = new Map()
  const usedAvatars = new Map() // avatar name -> count
  let executive = kit.avatars.find((avatar) => avatar.name === CEO_AVATARS.man)
  const staff = kit.avatars.filter((avatar) => !CEO_MODELS.includes(avatar.name))
  const headPosition = new THREE.Vector3()
  const walkDirection = new THREE.Vector3()
  const avoidance = new THREE.Vector3()
  const spotOwner = new Map() // spot -> key
  // Reserve on assignment, before anyone else picks a spot, even if the avatar hasn't arrived.
  const setPlace = (person, place) => {
    const previous = person.place
    if (previous?.kind === 'spot' && spotOwner.get(previous.spot) === person.key) {
      spotOwner.delete(previous.spot)
    }
    person.place = place
    person.face = null
    if (place?.kind === 'spot') spotOwner.set(place.spot, person.key)
  }
  let wing = null
  const applyWing = (person) => {
    person.root.visible = !wing || person.key === 'you' || person.workspace === wing
  }
  const changeFloor = (next, agents) => {
    floor = next
    spotOwner.clear()
    for (const person of [...people.values()]) {
      const agent = agents.get(person.key)
      const place = agent && desiredPlace(null, agent)
      if (!place) {
        remove(person)
        continue
      }
      person.mixer.stopAllAction()
      person.action = null
      person.path.length = 0
      person.settle = null
      person.leaving = false
      setPlace(person, place)
      person.workspace = agent?.workspace ?? null
      settle(person)
      applyWing(person)
      person.mixer.update(0)
    }
  }

  const pickAvatar = (key) => {
    // Prefer someone not in the office yet; otherwise reuse the least-used look.
    let best = staff[0]
    let bestCount = Infinity
    const offset = [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % staff.length
    for (let i = 0; i < staff.length; i++) {
      const avatar = staff[(offset + i) % staff.length]
      const count = usedAvatars.get(avatar.name) ?? 0
      if (count < bestCount) (best = avatar), (bestCount = count)
    }
    usedAvatars.set(best.name, bestCount + 1)
    return best
  }

  const spawn = (key, workspace = null, kind = '', style) => {
    const chosen = staff[Number(style?.model) - 1]
    if (chosen) usedAvatars.set(chosen.name, (usedAvatars.get(chosen.name) ?? 0) + 1)
    const avatar = key === 'you' ? executive : chosen ?? pickAvatar(key)
    const energy = style?.personality === 'calm' ? 0.75 : style?.personality === 'lively' ? 1.25 : 1
    const body = cloneSkinned(avatar.scene)
    const root = new THREE.Group()
    root.add(body)
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.8, 8), new THREE.MeshBasicMaterial({ visible: false }))
    hit.position.y = 0.9
    root.add(hit)
    scene.add(root)
    const mixer = new THREE.AnimationMixer(body)
    const head = headOf(body)
    const hash = [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
    // Clothes take the agent kind's colour (as its name tag and desk do), with a little per-agent drift.
    const wardrobeHue = kind ? (hueOf(kind) + ((hash % 41) - 20) + 360) % 360 : hash % 360
    const wardrobe = new THREE.Color().setHSL((Number(style?.hue) || wardrobeHue) / 360, 0.55, 0.68)
    const materials = []
    let headMesh = null
    body.traverse((part) => {
      if (!part.isMesh || Array.isArray(part.material)) return
      if (/head|face/i.test(part.name) && !headMesh) {
        part.material = part.material.clone()
        materials.push(part.material)
        headMesh = part
      }
      if (key !== 'you' && (CLOTHING.test(part.material?.name ?? '') || (style?.hue && /_body$/.test(part.material?.name)))) {
        part.material = part.material.clone()
        materials.push(part.material)
        part.material.color.multiply(wardrobe)
      }
    })
    const person = {
      key,
      workspace,
      avatar, materials, style, energy,
      root,
      hit,
      head,
      headMesh,
      headBase: { x: head?.rotation.x ?? 0, y: head?.rotation.y ?? 0 },
      mixer,
      clips: kit.motion[avatar.gender],
      m: kit.metrics[avatar.gender],
      action: null,
      clipId: null,
      mode: 'idle', // seated | standing | walking | aligning | sitting | rising | settling
      place: null, // { kind: 'desk', desk } | { kind: 'spot', spot } | { kind: 'exit' }
      path: [],
      state: 'working',
      nextFidget: 0,
      settle: null, // { from, to, t, then } while easing onto or off a lounge seat
      stayUntil: 0, // when a person at a hangout may move on to another
      leaving: false,
      leaveAt: 0, // when a missing agent starts walking out
      face: null, // key of someone at the same hangout to look at
      sipUntil: 0,
      ackUntil: 0, // brief look toward the door on arrival or departure
      arms: armsOf(body),
      gesture: null, // { type, start } while the arms are posed over the captured motion
      nextGesture: performance.now() + 4000 + Math.random() * 8000, // next call for help
    }
    mixer.addEventListener('finished', (e) => e.action === person.action && finishTransition(person))
    people.set(key, person)
    applyWing(person)
    return person
  }

  // --- animation ---------------------------------------------------------------------------

  const play = (person, id, { once = false, fade = 0.35 } = {}) => {
    const clip = person.clips[id]
    const next = person.mixer.clipAction(clip)
    next.reset()
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity)
    next.clampWhenFinished = once
    next.timeScale = id === 'walk' ? WALK_PACE * person.energy : 1
    // Offset loops so a room full of people never breathes in unison.
    if (!once) next.time = Math.random() * clip.duration
    next.play()
    if (person.action && person.action !== next) person.action.crossFadeTo(next, fade, false)
    person.action = next
    person.clipId = id
  }

  // --- gestures ------------------------------------------------------------------------------
  // Arms are posed over whatever clip is playing: cheering when a task finishes, a wave when an
  // agent needs you, both arms up and flailing when it is blocked. Each arm bone is aimed at a
  // world direction, shoulder first, and eased in and out.
  const GESTURES = {
    cheer: { dur: 2.6, only: 0, wave: 0.45, speed: 11 },
    wave: { dur: 3.2, only: -1, wave: 0.6, speed: 8 },
    distress: { dur: 3.6, only: 0, wave: 0.85, speed: 14 },
  }
  const gp0 = new THREE.Vector3()
  const gp1 = new THREE.Vector3()
  const gdir = new THREE.Vector3()
  const gtarget = new THREE.Vector3()
  const gside = new THREE.Vector3()
  const gforward = new THREE.Vector3()
  const gdelta = new THREE.Quaternion()
  const gworld = new THREE.Quaternion()
  const gparent = new THREE.Quaternion()
  const aim = (bone, child, target, weight) => {
    bone.updateWorldMatrix(true, false)
    child.updateWorldMatrix(true, false)
    bone.getWorldPosition(gp0)
    child.getWorldPosition(gp1)
    gdir.subVectors(gp1, gp0).normalize()
    gdelta.setFromUnitVectors(gdir, target)
    bone.getWorldQuaternion(gworld).premultiply(gdelta)
    bone.parent.getWorldQuaternion(gparent).invert()
    bone.quaternion.slerp(gparent.multiply(gworld), weight)
    bone.updateMatrixWorld(true)
  }
  const startGesture = (person, type) => {
    const now = performance.now()
    person.gesture = { type, start: now }
    // Someone left waiting calls out again now and then, blocked ones more often.
    person.nextGesture = now + (type === 'distress' ? 6000 : 10000) + Math.random() * 7000
  }
  const animateGesture = (person, now) => {
    const gesture = person.gesture
    if (!gesture) return
    const spec = GESTURES[gesture.type]
    const t = (now - gesture.start) / 1000
    if (t >= spec.dur) {
      person.gesture = null
      return
    }
    const weight = THREE.MathUtils.smoothstep(Math.min(t, spec.dur - t), 0, 0.35)
    const yaw = person.root.rotation.y
    gside.set(1, 0, 0).applyAxisAngle(UP, yaw)
    gforward.set(0, 0, 1).applyAxisAngle(UP, yaw)
    for (const arm of person.arms) {
      if (spec.only && arm.s !== spec.only) continue
      gtarget.copy(UP).addScaledVector(gside, arm.s * 0.6).addScaledVector(gforward, 0.1).normalize()
      aim(arm.upper, arm.fore, gtarget, weight)
      const sway = Math.sin(t * spec.speed * person.energy + (arm.s > 0 ? 0 : 1.7))
      gtarget.copy(UP).addScaledVector(gside, arm.s * (0.3 + spec.wave * sway)).normalize()
      aim(arm.fore, arm.hand, gtarget, weight)
    }
  }

  const local = (person, v) => v.clone().setY(0).applyAxisAngle(UP, person.root.rotation.y)

  // Root position that puts the pelvis of `pose` at `pelvis`, for a person facing `yaw`.
  const rootFor = (person, pelvis, pose, yaw) => {
    const offset = person.m[pose].clone().setY(0).applyAxisAngle(UP, yaw)
    return new THREE.Vector3(pelvis.x - offset.x, 0, pelvis.z - offset.z)
  }

  const seatOf = (place) =>
    place.kind === 'reserved' ? place.seat :
      place.kind === 'desk' ? place.desk.seat : place.kind === 'spot' && place.spot.sit ? place.spot : null

  const settle = (person) => {
    const { place } = person
    if (place.kind === 'exit') return remove(person)
    if (place.kind === 'spot') person.stayUntil = stayEnd(performance.now())
    const seat = seatOf(place)
    if (seat) {
      person.root.position.copy(rootFor(person, seat.pelvis, 'seated', seat.yaw))
      person.root.rotation.y = seat.yaw
      person.mode = 'seated'
      if (place.kind === 'desk') place.desk.chair('seated')
      fidget(person, true)
    } else {
      person.root.position.set(place.spot.x, 0, place.spot.z)
      person.root.rotation.y = place.spot.yaw
      person.mode = 'standing'
      play(person, 'stand_idle')
    }
    person.mixer.update(0)
  }

  const fidget = (person, now = false) => {
    const social = person.place?.kind === 'spot'
    const pool = person.place?.kind === 'reserved' ? SEATED.executive :
      social ? SEATED.social : SEATED[person.state] ?? SEATED.working
    const id = !social && (now || !pool.includes(person.clipId)) ? pool[0] : pool[Math.floor(Math.random() * pool.length)]
    if (id !== person.clipId || now) play(person, id)
    person.nextFidget = performance.now() + (12000 + Math.random() * 16000) / person.energy
  }

  // Ease the root between the standing point in front of a lounge seat and the seat itself while
  // the clip blends between standing and sitting.
  const startSettling = (person, from, to, clip, then) => {
    person.mode = 'settling'
    person.settle = { from: from.clone(), to, t: 0, then }
    play(person, clip, { fade: SETTLE_TIME })
  }

  const stepSettling = (person, dt) => {
    const s = person.settle
    s.t = Math.min(1, s.t + dt / SETTLE_TIME)
    person.root.position.lerpVectors(s.from, s.to, THREE.MathUtils.smoothstep(s.t, 0, 1))
    if (s.t < 1) return
    person.settle = null
    s.then()
  }

  const finishTransition = (person) => {
    if (person.mode === 'sitting') return settle(person)
    if (person.mode === 'rising') {
      // Hand over from the stand-up pose to walking without moving the pelvis.
      const pelvis = person.root.position.clone().add(local(person, person.m.standEnd))
      person.root.position.copy(pelvis.sub(local(person, person.m.walk)))
      startWalking(person)
    }
  }

  // --- movement ----------------------------------------------------------------------------

  const aisleNear = (x) => floor.aisles.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a))

  const route = (from, to) => {
    const a = aisleNear(from.x)
    const b = aisleNear(to.x)
    const points = [new THREE.Vector3(a, 0, from.z)]
    if (a !== b) {
      const cross = floor.crossings.reduce((best, z) =>
        Math.abs(from.z - z) + Math.abs(to.z - z) < Math.abs(from.z - best) + Math.abs(to.z - best) ? z : best,
      )
      points.push(new THREE.Vector3(a, 0, cross), new THREE.Vector3(b, 0, cross))
    }
    points.push(new THREE.Vector3(b, 0, to.z), new THREE.Vector3(to.x, 0, to.z))
    return points.filter((p, i) => i === 0 || p.distanceToSquared(points[i - 1]) > 0.01)
  }

  // Where the root must stand to begin the final move into a place, and the yaw to face.
  const arrival = (person, place) => {
    if (place.kind === 'exit') return { at: floor.entrance.clone(), yaw: Math.PI }
    const seat = seatOf(place)
    if (seat?.approach) return { at: seat.approach.clone(), yaw: seat.yaw }
    if (seat) {
      const root = rootFor(person, seat.pelvis, 'sitEnd', seat.yaw)
      return { at: root.add(local({ root: { rotation: { y: seat.yaw } } }, person.m.sitStart)), yaw: seat.yaw }
    }
    return { at: new THREE.Vector3(place.spot.x, 0, place.spot.z), yaw: place.spot.yaw }
  }

  const goTo = (person, place) => {
    const wasSeated = person.mode === 'seated'
    const oldPlace = person.place
    const leaving = oldPlace && seatOf(oldPlace)
    setPlace(person, place)
    if (place.kind === 'spot') inviteToGame(person, place.spot)
    person.settle = null
    if (REDUCED_MOTION) {
      person.mode = 'idle'
      person.path.length = 0
      applyWing(person)
      if (place.kind === 'exit') return remove(person)
      return settle(person)
    }
    // The desk chair makes way: pulled out ready before someone arrives, pushed aside as they
    // stand up, and slid in under them only once they are lowering onto it.
    if (wasSeated && oldPlace?.kind === 'desk') {
      const rise = person.clips.stand_up.duration
      oldPlace.desk.chair('out', { delay: 0.25 * rise, duration: 0.35 * rise })
    }
    if (place.kind === 'desk') place.desk.chair('ready', { duration: 0.8 })
    if (wasSeated && leaving?.approach) {
      startSettling(person, person.root.position, leaving.approach.clone(), 'stand_idle', () => startWalking(person))
      return
    }
    if (wasSeated) {
      person.mode = 'rising'
      play(person, 'stand_up', { once: true, fade: 0.25 })
      return
    }
    startWalking(person)
  }

  const startWalking = (person) => {
    const { at } = arrival(person, person.place)
    const path = floor.route ? floor.route(person.root.position, at) : route(person.root.position, at)
    if (!path) {
      if (person.place.kind === 'exit') return remove(person)
      if (person.place.kind === 'desk') person.place.desk.chair('tucked', { duration: 0.6 })
      setPlace(person, null)
      person.mode = 'standing'
      play(person, 'stand_idle')
      return
    }
    person.path = path
    person.mode = 'walking'
    if (person.clipId !== 'walk') play(person, 'walk', { fade: 0.3 })
  }

  const stepWalking = (person, dt) => {
    const target = person.path[0]
    if (!target) return arrive(person)
    const pos = person.root.position
    const to = walkDirection.subVectors(target, pos)
    avoidance.set(0, 0, 0)
    for (const other of people.values()) {
      if (other === person || other.mode !== 'walking') continue
      const dx = pos.x - other.root.position.x
      const dz = pos.z - other.root.position.z
      const d2 = dx * dx + dz * dz
      if (d2 < 0.81 && d2 > 0.0001) {
        const d = Math.sqrt(d2)
        avoidance.x += (dx / d) * (0.9 - d)
        avoidance.z += (dz / d) * (0.9 - d)
      }
    }
    to.addScaledVector(avoidance, 0.55)
    const distance = to.length()
    const yaw = Math.atan2(to.x, to.z)
    turnToward(person, yaw, dt)
    const step = person.m.walkSpeed * WALK_PACE * person.energy * dt
    if (distance <= step) {
      pos.copy(target)
      person.path.shift()
    } else {
      pos.addScaledVector(to.divideScalar(distance), step)
    }
  }

  const turnToward = (person, yaw, dt) => {
    const r = person.root.rotation
    const delta = Math.atan2(Math.sin(yaw - r.y), Math.cos(yaw - r.y))
    r.y += Math.sign(delta) * Math.min(Math.abs(delta), TURN_RATE * dt)
    return Math.abs(delta) < 0.02
  }
  // Heads glance at the monitor, the door, a neighbour at a hangout, or an imaginary cup.
  // The head bone already has a base pose; all of this is a small offset from it.
  const animateGaze = (person, now) => {
    if (!person.head) return
    let yaw = 0
    let pitch = 0
    if (now < person.ackUntil) {
      yaw = Math.atan2(floor.entrance.x - person.root.position.x, floor.entrance.z - person.root.position.z) - person.root.rotation.y
      pitch = -0.04
    } else if (person.face && (person.mode === 'seated' || person.mode === 'standing')) {
      const other = people.get(person.face)
      if (other) yaw = Math.atan2(other.root.position.x - person.root.position.x, other.root.position.z - person.root.position.z) - person.root.rotation.y
    } else if (person.mode === 'seated') {
      yaw = person.state === 'working' ? Math.sin(now / 2600 + person.key.length) * 0.09 : Math.sin(now / 4100) * 0.16
      pitch = person.state === 'working' ? 0.12 : person.state === 'done' ? -0.05 : 0.04
    }
    if (now < person.sipUntil) pitch += 0.2
    yaw = THREE.MathUtils.clamp(yaw, -0.6, 0.6)
    person.head.rotation.y = THREE.MathUtils.lerp(person.head.rotation.y, person.headBase.y + yaw, 0.08)
    person.head.rotation.x = THREE.MathUtils.lerp(person.head.rotation.x, person.headBase.x + pitch, 0.08)
    if (person.headMesh?.material?.emissive) {
      person.headMesh.material.emissive.setHex(GLOW[person.state] ?? GLOW.working)
      person.headMesh.material.emissiveIntensity = 0.12
    }
  }

  const arrive = (person) => {
    const { place } = person
    if (place.kind === 'exit') return remove(person)
    const seat = seatOf(place)
    if (!seat) return settle(person)
    person.mode = 'aligning'
  }

  const stepAligning = (person, dt) => {
    const seat = seatOf(person.place)
    if (!turnToward(person, seat.yaw, dt)) return
    person.root.rotation.y = seat.yaw
    if (seat.approach) {
      const clip = SEATED.social[Math.floor(Math.random() * SEATED.social.length)]
      startSettling(person, person.root.position, rootFor(person, seat.pelvis, 'seated', seat.yaw), clip, () => {
        person.mode = 'seated'
        person.stayUntil = stayEnd(performance.now())
        person.nextFidget = performance.now() + 12000 + Math.random() * 16000
      })
      return
    }
    person.root.position.copy(rootFor(person, seat.pelvis, 'sitEnd', seat.yaw))
    if (person.place.kind === 'desk') {
      const sit = person.clips.sit_down.duration
      person.place.desk.chair('seated', { delay: 0.42 * sit, duration: 0.33 * sit })
    }
    person.mode = 'sitting'
    play(person, 'sit_down', { once: true, fade: 0.3 })
  }

  const remove = (person) => {
    setPlace(person, null)
    scene.remove(person.root)
    person.mixer.stopAllAction()
    person.mixer.uncacheRoot(person.mixer.getRoot())
    person.root.traverse((object) => {
      if (object.isSkinnedMesh) object.skeleton.dispose()
    })
    for (const material of person.materials) material.dispose()
    person.hit.geometry.dispose()
    person.hit.material.dispose()
    if (person.key !== 'you') usedAvatars.set(person.avatar.name, Math.max(0, (usedAvatars.get(person.avatar.name) ?? 1) - 1))
    people.delete(person.key)
  }

  // --- placement ---------------------------------------------------------------------------

  let breaks = BREAKS.relax
  const stayEnd = (now) => now + (breaks ? breaks.stay[0] + Math.random() * breaks.stay[1] : 0)

  // A free social place for `key`, away from the hangout it is leaving. Hangouts where someone
  // already is are likelier, so people tend to gather, but some still keep to themselves.
  const pickSpot = (key, leaving = null) => {
    const occupied = new Set()
    for (const [spot, owner] of spotOwner) if (owner !== key) occupied.add(spot.group)
    const options = floor.spots.filter((spot) =>
      (!spotOwner.has(spot) || spotOwner.get(spot) === key) && (!leaving || spot.group !== leaving))
    const weight = (spot) => (occupied.has(spot.group) ? (breaks?.join ?? 1) * (GAME_TABLE.test(spot.group ?? '') ? 3 : 1) : 1)
    let roll = Math.random() * options.reduce((sum, spot) => sum + weight(spot), 0)
    return options.find((spot) => (roll -= weight(spot)) < 0) ?? null
  }

  // A table game needs two. When someone takes a place at a ping-pong table or table football,
  // another finished agent resting at a different hangout is asked to take the opposite side, so
  // a pair forms instead of waiting for two people to wander there by chance.
  const GAME_TABLE = /^(pingpong|foosball)/i
  const inviteToGame = (player, spot) => {
    if (!breaks || !GAME_TABLE.test(spot.group ?? '')) return
    const opposite = floor.spots.find((s) => s.group === spot.group && s !== spot && !spotOwner.has(s))
    if (!opposite) return
    const candidates = [...people.values()].filter((p) =>
      p !== player && !p.leaving && p.state === 'done' && p.place?.kind === 'spot' &&
      !GAME_TABLE.test(p.place.spot.group ?? '') && (p.mode === 'seated' || p.mode === 'standing'))
    if (candidates.length) goTo(candidates[Math.floor(Math.random() * candidates.length)], { kind: 'spot', spot: opposite })
  }

  // Where an agent belongs: its desk, or a hangout once it is done (breaks permitting). Agents
  // without a desk (more agents than desks) hot-desk at a hangout whatever their state, and are
  // left out (null) only when every hangout is taken.
  const desiredPlace = (person, agent) => {
    if (agent.reservedSeat) return { kind: 'reserved', seat: agent.reservedSeat }
    if ((agent.state === 'done' && breaks) || !agent.desk) {
      if (person?.place?.kind === 'spot') return person.place
      const spot = pickSpot(agent.key)
      if (spot) return { kind: 'spot', spot }
    }
    return agent.desk ? { kind: 'desk', desk: agent.desk } : null
  }

  // Someone who has spent a while at one hangout may wander over to another.
  const roam = (person, now) => {
    person.stayUntil = stayEnd(now)
    if (!breaks || Math.random() > breaks.move) return
    const spot = pickSpot(person.key, person.place.spot.group)
    if (!spot) return
    person.face = breaks === BREAKS.mingle ? spotOwner.get(spot) ?? null : null
    if (person.face === person.key) person.face = null
    if (/coffee|cafe|bar/i.test(spot.group ?? '')) person.sipUntil = now + 2600
    goTo(person, { kind: 'spot', spot })
  }

  const samePlace = (a, b) => a && b && a.kind === b.kind && a.desk === b.desk && a.spot === b.spot

  return {
    changeFloor,
    setExecutiveAvatar(choice) {
      const name = CEO_AVATARS[choice]
      if (!name || name === executive.name) return
      executive = kit.avatars.find((avatar) => avatar.name === name)
      const current = people.get('you')
      if (!current) return
      const place = current.place
      remove(current)
      const next = spawn('you')
      next.state = current.state
      setPlace(next, place)
      settle(next)
    },
    setWing(workspace) {
      wing = workspace ?? null
      for (const person of people.values()) applyWing(person)
    },
    // 'desk' | 'relax' | 'mingle'; the next sync moves people to match.
    setBreaks(style) {
      breaks = BREAKS[style] === undefined ? BREAKS.relax : BREAKS[style]
    },
    clearAgents(keepKey) {
      for (const person of people.values()) {
        if (person.key === keepKey) continue
        if (person.place?.kind === 'desk') person.place.desk.chair('tucked')
        remove(person)
      }
    },
    sync(agents, firstSync, offline = []) {
      // A lost connection is not a departure. Stop showing the last action immediately.
      for (const { key } of offline) {
        const person = people.get(key)
        if (!person) continue
        if (person.place?.kind === 'desk') person.place.desk.chair('tucked')
        remove(person)
      }
      const keep = new Set()
      for (const agent of agents) {
        let person = people.get(agent.key)
        const restyle = person && person.style !== agent.style
        if (restyle) {
          if (person.place?.kind === 'desk') person.place.desk.chair('tucked')
          remove(person)
          person = null
        }
        const stateChanged = person && person.state !== agent.state
        if (person) {
          person.workspace = agent.workspace ?? person.workspace ?? null
          person.leaving = false
          person.leaveAt = 0
          person.state = agent.state
        }
        if (!person) {
          const place = desiredPlace(null, agent)
          if (!place) continue
          keep.add(agent.key)
          person = spawn(agent.key, agent.workspace, agent.kind, agent.style)
          person.state = agent.state
          setPlace(person, place)
          if (firstSync || restyle || REDUCED_MOTION || place.kind === 'reserved') {
            settle(person)
          } else {
            person.root.position.copy(floor.entrance)
            person.root.rotation.y = Math.PI
            if (place.kind === 'desk') place.desk.chair('ready', { duration: 0.8 })
            startWalking(person)
          }
          person.ackUntil = performance.now() + 1400
          continue
        }
        keep.add(agent.key)
        applyWing(person)
        // Back before reaching the door: turn around instead of leaving an empty desk.
        const place = desiredPlace(person, agent)
        if (place && !samePlace(place, person.place)) goTo(person, place)
        else if (stateChanged && person.mode === 'seated') fidget(person, true)
      }
      for (const person of [...people.values()]) {
        if (keep.has(person.key)) continue
        if (!person.leaving) {
          person.leaving = true
          person.leaveAt = performance.now() + LEAVE_DELAY
        }
        if (REDUCED_MOTION || (person.place?.kind !== 'exit' && performance.now() >= person.leaveAt && !MOVING.has(person.mode))) goTo(person, { kind: 'exit' })
        person.ackUntil = performance.now() + 900
      }
    },
    update(dt) {
      if (REDUCED_MOTION) return
      const now = performance.now()
      for (const person of people.values()) {
        if (person.leaving && person.leaveAt && now >= person.leaveAt && person.place?.kind !== 'exit' && !MOVING.has(person.mode)) goTo(person, { kind: 'exit' })
        if (person.mode === 'walking') stepWalking(person, dt)
        else if (person.mode === 'aligning') stepAligning(person, dt)
        else if (person.mode === 'settling') stepSettling(person, dt)
        else if (person.place?.kind === 'spot' && !person.leaving && now > person.stayUntil &&
          (person.mode === 'seated' || person.mode === 'standing')) roam(person, now)
        else if (person.mode === 'seated' && now > person.nextFidget) fidget(person)
        person.mixer.update(dt)
        if (!person.gesture && !person.leaving && now > person.nextGesture && (person.mode === 'seated' || person.mode === 'standing')) {
          if (person.state === 'blocked') startGesture(person, 'distress')
          else if (person.state === 'waiting') startGesture(person, 'wave')
        }
        animateGesture(person, now)
        if ((person.mode === 'seated' || person.mode === 'standing') && person.face) {
          const other = people.get(person.face)
          if (other) turnToward(person, Math.atan2(other.root.position.x - person.root.position.x, other.root.position.z - person.root.position.z), dt)
        }
        animateGaze(person, now)
      }
    },
    // 'cheer' | 'wave' | 'distress': pose the person's arms for a few seconds.
    gesture(key, type) {
      const person = people.get(key)
      if (person?.arms.length && GESTURES[type] && !REDUCED_MOTION) startGesture(person, type)
    },
    // Tables with exactly two people standing at them: [{ group, kind: 'pingpong' | 'foosball',
    // a: { key, x, z }, b }]. They are playing.
    games() {
      const byGroup = new Map()
      for (const person of people.values()) {
        const spot = person.place?.kind === 'spot' ? person.place.spot : null
        if (!spot || person.mode !== 'standing' || person.leaving || !/^(pingpong|foosball)/i.test(spot.group ?? '')) continue
        if (!byGroup.has(spot.group)) byGroup.set(spot.group, [])
        byGroup.get(spot.group).push({ key: person.key, x: spot.x, z: spot.z })
      }
      return [...byGroup]
        .filter(([, players]) => players.length === 2)
        .map(([group, [a, b]]) => ({ group, kind: /^ping/i.test(group) ? 'pingpong' : 'foosball', a, b }))
    },
    head(key) {
      const person = people.get(key)
      return person?.root.visible ? person.head.getWorldPosition(headPosition) : null
    },
    pick(raycaster) {
      const visible = [...people.values()].filter((person) => person.root.visible)
      const hits = raycaster.intersectObjects(visible.map((person) => person.hit))
      return hits.length ? visible.find((person) => person.hit === hits[0].object).key : null
    },
    dispose() {
      for (const person of people.values()) remove(person)
    },
    // Someone is walking, turning, sitting down or standing up; the office renders smoother then.
    get moving() {
      for (const person of people.values()) if (person.gesture || MOVING.has(person.mode)) return true
      return false
    },
  }
}
