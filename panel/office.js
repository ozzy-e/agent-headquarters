// The office: a Manhattan loft floor built and lit in Blender (tools/build_office.py), or one of
// eleven hub offices built in Three.js (hub-interior.js), seen isometrically with the ceiling and
// the two near walls cut away; one person per agent, at one of twelve desks or hot-desking in the
// hangouts once the desks are taken.
//
// createOffice(host, { onPick }) renders into `host` and resolves once the office is built:
//   setAgents(team)    seats live agents and updates the wall boards from the same counts
//   deskOf(key)        the desk number (1-based) an agent sits at, or null
//   select(key|null)   focuses that person and brings their name tag forward; null fits the floor
//   setOptions(o)      tags ('all' | 'active' | 'off'), tagLabel ('agent' | 'task' | 'project'),
//                      breaks ('desk' | 'relax' | 'mingle'), camera, city, saver, daylight, tree,
//                      weather, lighting ('auto' | 'golden' | 'overcast' | 'night'), wing
//                      (workspace to highlight) and ceoAvatar; any subset
//   setHub(hub)        swaps the interior, window view and weather without rebuilding the cast
//   setActive(on)    pauses or resumes rendering and the scene's clock and observers
//   dispose()
// onPick(key|null) fires when a person or desk (or empty floor) is clicked. Camera moves and
// walking respect the system's reduced-motion setting.
//
// The room's light is baked: room.gltf carries a second UV set for lightmap.jpg, which holds
// irradiance / LIGHTMAP_SCALE. Baked surfaces take no live lights; people, chairs, plants and the
// desk lamps do.

import * as THREE from 'three/webgpu'
import { pass, mrt, output, emissive, normalView, screenUV, builtinAOContext, vec4 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { withHiddenScreens } from './studio.js'
import { loadCast, createCast } from './people.js'
import { createTag, hueOf, tagText } from './tags.js'
import { createTree } from './tree.js'
import { DEFAULT_HUB, hubById } from './hubs.js'
import { needsYou } from './team.js'

const LIGHTMAP_SCALE = 4 // must match tools/build_office.py
const BAKED_EXPOSURE = 2 ** 0.4 // Blender's view exposure (EXPOSURE stops in build_office.py)
// More end-on in narrow tabs so the floor can fill the width without hiding the lounge.
const WIDE_VIEW = new THREE.Vector3(-1, 1, 1).normalize()
const NARROW_VIEW = new THREE.Vector3(-2, 2.25, 1).normalize()
// Align the long dimension of the floor with the tab on very tall panels.
const SLIM_VIEW = new THREE.Vector3(-1, 2.65, 0.025).normalize()
const VIEW_DISTANCE = 60
const FRAME_TOP = 90 // CSS px below the controls when there is no skyline
const CITY_FRAME_TOP = 160
const MAX_EXTRA_STOREYS = 24
const FRAME_GUTTER = 8 // CSS px below the building when height limits the fit
// Task chair poses in desk space (+x toward the screens). People walk in to sit from behind and
// a little to -z, and stand up toward +z, so the chair waits on +z ('ready') and is pushed off
// to -z ('out') when they leave.
const CHAIR = (seatX) => ({
  tucked: { x: -0.6, z: 0, turn: 0 },
  seated: { x: seatX + 0.03, z: 0.05, turn: 0 },
  ready: { x: -1.0, z: 0.55, turn: 0.45 },
  out: { x: -1.0, z: -0.5, turn: -0.45 },
})
const LOOK = {
  working: { screen: 1.25, tint: 0xffffff, spill: 0.32, lamp: 0, signal: 0x2e8aff, note: 0 },
  waiting: { screen: 0.5, tint: 0xffe2bd, spill: 0.12, lamp: 1, signal: 0xffad4d, note: 0xffad4d },
  blocked: { screen: 0.5, tint: 0xffd0b0, spill: 0.12, lamp: 1, pulse: true, signal: 0xd64f35, note: 0xd64f35 },
  done: { screen: 0.16, tint: 0xb8c6d6, spill: 0, lamp: 0, signal: 0x707981, note: 0 },
  empty: { screen: 0, tint: 0x000000, spill: 0, lamp: 0, signal: 0x20262c, note: 0 },
}
const REDUCED_MOTION = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

const vec = (a) => new THREE.Vector3(...a)
const asSpot = (s) => {
  if (!s.sit) return s
  const approach = s.approach && new THREE.Vector3(s.approach[0], 0, s.approach[1])
  return { ...s, pelvis: vec(s.pelvis), approach }
}

const localHour = (timeZone, date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date)
  const value = (type) => Number(parts.find((part) => part.type === type).value)
  return value('hour') + value('minute') / 60
}
// 1 in daylight, 0 at night, easing through dawn (5:30–8:00) and dusk (17:00–19:30) local time.
const daylightAt = (timeZone, date = new Date()) => {
  const hour = localHour(timeZone, date)
  return THREE.MathUtils.smoothstep(hour, 5.5, 8) * (1 - THREE.MathUtils.smoothstep(hour, 17, 19.5))
}
// How golden the light is: strongest through sunrise and sunset, zero at noon and midnight.
const warmthAt = (timeZone, date = new Date()) => {
  const hour = localHour(timeZone, date)
  return Math.max(THREE.MathUtils.smoothstep(hour, 5, 7) * (1 - THREE.MathUtils.smoothstep(hour, 8, 10)),
    THREE.MathUtils.smoothstep(hour, 16, 18) * (1 - THREE.MathUtils.smoothstep(hour, 19, 21)))
}

// Whether WebGPU really works here: an adapter, and a canvas that hands out a WebGPU context.
// three.js otherwise discovers a broken WebGPU halfway through start-up and falls back to WebGL 2
// on the same canvas, which a canvas that WebGPU has claimed refuses (Orca on some Macs: "Cannot
// read properties of null (reading 'getSupportedExtensions')"). Probing on a scratch canvas lets
// us start WebGL 2 on a clean one instead.
async function webgpuWorks(signal) {
  try {
    if (!navigator.gpu || !(await navigator.gpu.requestAdapter()) || signal.aborted) return false
    return Boolean(document.createElement('canvas').getContext('webgpu'))
  } catch {
    return false
  }
}

// A GPU renderer: WebGPU when it works, else WebGL 2, and if that still fails, WebGL 2 without
// antialiasing. Each failure is logged.
async function createRenderer(signal) {
  const gpu = await webgpuWorks(signal)
  signal.throwIfAborted()
  if (!gpu) console.warn('[hq] WebGPU is not usable here; using WebGL 2')
  const attempts = [
    ...(gpu ? [['WebGPU', { antialias: true, alpha: true }]] : []),
    ['WebGL 2', { forceWebGL: true, antialias: true, alpha: true }],
    ['WebGL 2 without antialiasing', { forceWebGL: true, antialias: false, alpha: true }],
  ]
  let last
  for (const [label, options] of attempts) {
    let renderer
    try {
      renderer = new THREE.WebGPURenderer(options)
      await renderer.init()
      signal.throwIfAborted()
      return renderer
    } catch (error) {
      if (renderer) await disposeRenderer(renderer)
      signal.throwIfAborted()
      last = error
      console.warn(`[hq] graphics (${label}) failed:`, error?.message ?? error)
    }
  }
  throw new Error(`This Orca gave the panel no usable graphics (neither WebGPU nor WebGL 2): ${last?.message ?? last}`)
}

async function disposeRenderer(renderer) {
  const loseContext = renderer.backend.isWebGLBackend && renderer.getContext()?.getExtension('WEBGL_lose_context')
  try {
    await renderer.dispose()
  } catch (error) {
    if (renderer.initialized) console.warn('[hq] renderer disposal failed', error)
  } finally {
    loseContext?.loseContext?.()
    renderer.domElement.remove()
  }
}

export async function createOffice(host, { onPick, onHover, signal }) {
  const response = await fetch('./assets/office/layout.json', { signal })
  if (!response.ok) throw new Error(`Office layout unavailable (${response.status})`)
  const layout = await response.json()
  signal.throwIfAborted()
  const renderer = await createRenderer(signal)
  const roots = new Set()
  const textures = new Set()
  const cleanups = [() => disposeRenderer(renderer), () => disposeSceneResources(roots, textures)]
  let disposed = false
  const dispose = async () => {
    if (disposed) return
    disposed = true
    await Promise.all(cleanups.reverse().map(async (cleanup) => {
      try {
        await cleanup()
      } catch (error) {
        console.warn('[hq] office cleanup failed', error)
      }
    }))
  }
  // Image and model loads already in progress can still finish after a sibling load fails.
  const ownRoot = (root) => {
    if (disposed) disposeSceneResources([root], new Set())
    else roots.add(root)
    return root
  }
  const ownTexture = (texture) => {
    if (disposed) texture.dispose()
    else textures.add(texture)
    return texture
  }
  const manager = new THREE.LoadingManager()
  const abortLoads = () => manager.abort()
  signal.addEventListener('abort', abortLoads, { once: true })
  try {
    signal.throwIfAborted()
    const [kit, hubBuilders] = await Promise.all([
      loadKit(renderer, manager, ownRoot, ownTexture, signal),
      import('./hub-interior.js'),
    ])
    signal.throwIfAborted()
    const castKit = await loadCast(kit.gltf, ownRoot, signal)
    signal.throwIfAborted()
    const office = buildOffice(host, { onPick, onHover, renderer, layout, kit, castKit, hubBuilders, ownRoot, cleanups })
    return { ...office, dispose }
  } catch (error) {
    abortLoads()
    await dispose()
    throw error
  } finally {
    signal.removeEventListener('abort', abortLoads)
  }
}

function disposeSceneResources(roots, textures) {
  const visited = new Set()
  const geometries = new Set()
  const materials = new Set()
  for (const root of roots) {
    root.traverse((object) => {
      if (visited.has(object)) return
      visited.add(object)
      if (object.geometry) geometries.add(object.geometry)
      if (object.material) {
        for (const material of [object.material].flat()) materials.add(material)
      }
      if (object.isInstancedMesh) object.dispose()
      if (object.isSkinnedMesh) object.skeleton.dispose()
    })
  }
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value)
    material.dispose()
  }
  for (const geometry of geometries) geometry.dispose()
  for (const texture of textures) texture.dispose()
}

function buildOffice(host, { onPick, onHover, renderer, layout, kit, castKit, hubBuilders, ownRoot, cleanups }) {
  const newYorkFloor = {
    entrance: vec(layout.floor.entrance),
    aisles: layout.floor.aisles,
    crossings: layout.floor.crossings,
    spots: layout.floor.spots.map(asSpot),
  }
  const newYorkDesks = layout.benches.rows.flatMap((z) => layout.benches.xs.map((x) => ({ x, z, yaw: Math.PI })))

  renderer.setClearColor(0x000000, 0)
  const FULL_PIXEL_RATIO = Math.min(devicePixelRatio, 1.5)
  renderer.setPixelRatio(FULL_PIXEL_RATIO)
  renderer.setSize(host.clientWidth, host.clientHeight, false) // CSS owns the canvas display size
  renderer.toneMapping = THREE.AgXToneMapping
  renderer.toneMappingExposure = BAKED_EXPOSURE
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  host.appendChild(renderer.domElement)

  const scene = ownRoot(new THREE.Scene())
  const pmrem = new THREE.PMREMGenerator(renderer)
  const environment = new RoomEnvironment()
  try {
    const environmentTarget = pmrem.fromScene(environment, 0.04)
    scene.environment = environmentTarget.texture
    cleanups.push(() => environmentTarget.dispose())
  } finally {
    environment.dispose()
    pmrem.dispose()
  }
  scene.environmentIntensity = 0.5

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, VIEW_DISTANCE * 3)

  const { buildHubInterior, buildLoftExecutiveOffice, EXECUTIVE_DESK } = hubBuilders
  const newYork = new THREE.Group()
  newYork.add(kit.room, kit.surround, kit.props)
  const loftExecutive = buildLoftExecutiveOffice()
  newYork.add(loftExecutive.group)
  cleanups.push(() => {
    loftExecutive.group.removeFromParent()
    loftExecutive.dispose()
  })
  const streetView = buildOutside(newYork, kit, layout)
  const storeyHeight = -layout.room.facadeBottom
  const newYorkFacade = extendFacade(kit.surround, storeyHeight)
  cleanups.push(() => newYorkFacade.dispose())
  let extraStoreys = 0
  scene.add(newYork)
  const { sun, hemi } = buildLight(scene, layout)
  let active = false
  let activeInterior = null
  let hubRequest = 0
  cleanups.push(() => {
    ++hubRequest
    activeInterior?.group.removeFromParent()
    activeInterior?.dispose()
  })
  // One transparent canvas reused by every hub's window panes; its geometry is rebuilt per hub.
  const weatherCanvas = Object.assign(document.createElement('canvas'), { width: 768, height: 360 })
  const weatherTexture = new THREE.CanvasTexture(weatherCanvas)
  weatherTexture.colorSpace = THREE.SRGBColorSpace
  const weatherMaterial = new THREE.MeshBasicMaterial({ map: weatherTexture, transparent: true, depthWrite: false, toneMapped: false })
  let weather = null
  cleanups.push(() => {
    weather?.dispose()
    weatherTexture.dispose()
    weatherMaterial.dispose()
  })
  let weatherType = hubById(DEFAULT_HUB).weather
  let showWeather = true
  const buildWeather = () => {
    weather?.dispose()
    weather = null
    if (!showWeather || !weatherType || weatherType === 'clear') return
    const windows = activeInterior?.windows ?? layout.windows
    weather = createWeatherOverlay(scene, layout.room, windows, weatherType, weatherMaterial, activeInterior ? 0.115 : 0.515)
  }
  let grade = hubById(DEFAULT_HUB).grade
  const gradeColor = new THREE.Color()
  const setHub = async ({ id, skyline, timeZone, baked, tree: treeSpot, weather: hubWeather, grade: hubGrade }) => {
    const request = ++hubRequest
    let next = null
    if (!baked) {
      const image = await new THREE.ImageLoader().loadAsync(skyline)
      if (request !== hubRequest) return
      const interior = buildHubInterior(id, layout, kit.chair)
      let windows
      try {
        windows = buildHubWindows(interior.group, layout.room, interior.windows, image)
      } catch (error) {
        interior.dispose()
        throw error
      }
      const facade = extendFacade(interior.facade, storeyHeight)
      next = {
        ...interior,
        facade,
        view: windows.view,
        floor: {
          entrance: newYorkFloor.entrance,
          route: interior.route,
          spots: interior.spots.map(asSpot),
        },
        dispose() {
          facade.dispose()
          windows.dispose()
          interior.dispose()
        },
      }
    }
    if (activeInterior) {
      scene.remove(activeInterior.group)
      activeInterior.dispose()
    }
    activeInterior = next
    newYork.visible = !next
    if (next) scene.add(next.group)
    const facade = next?.facade ?? newYorkFacade
    facade.show(extraStoreys)
    const poses = next?.desks ?? newYorkDesks
    for (let i = 0; i < desks.length; i++) desks[i].setPose(poses[i])
    cast.changeFloor(next?.floor ?? newYorkFloor, castRoster)
    localTime = timeZone
    grade = hubGrade ?? hubById(id).grade
    spot = treeSpot
    placeTree()
    applyDaylight(true)
    placeTags()
    weatherType = hubWeather
    buildWeather()
    gradeColor.setHex(grade.sky)
    document.documentElement.style.setProperty('--grade', grade.ink)
    if (team) activeInterior?.setBoardView(boardView(team))
  }
  kit.chairs = createChairBatch(scene, kit.chair, newYorkDesks.length)
  const desks = newYorkDesks.map((pose) => buildDesk(scene, kit, layout.desk, pose))
  const ceoDesk = buildDesk(scene, kit, {
    seatX: -0.85,
    screens: [{ x: 0.225, y: 0.887, z: 0.37, w: 0.33, h: 0.20 }],
    lamp: { x: 0.23, y: 1.095, z: -0.58 },
    chairColor: 0xb48657,
  }, EXECUTIVE_DESK)
  ceoDesk.agent = 'you'
  ceoDesk.show('done')
  ceoDesk.chair('seated')
  const pickableDesks = [...desks, ceoDesk]
  const cast = createCast(scene, castKit, newYorkFloor)
  cleanups.push(() => cast.dispose())
  let castRoster = new Map()
  const CEO = { key: 'you', state: 'working', reservedSeat: ceoDesk.seat }
  const CEO_TAG = { key: CEO.key, state: CEO.state, kind: 'you', label: 'CEO', title: 'Executive Office' }
  // Baked surfaces already hold their light; live lights would light them twice.
  const unlit = renderer.lighting.createNode([])
  const bakedMaterials = new Set()
  for (const baked of [kit.room, kit.surround]) {
    baked.traverse((o) => {
      if (!o.isMesh) return
      for (const m of [o.material].flat()) {
        m.lightsNode = unlit
        bakedMaterials.add(m)
      }
    })
  }

  // Local time of day (optional): the sun sets on the office's own city. At night the sun is off,
  // the room keeps a warm indoor light, the baked loft dims, and the windows turn to night sky;
  // screens and lamps then carry the scene. Checked once a minute.
  const DAY = { sun: sun.intensity, hemi: hemi.intensity, sky: hemi.color.clone(), environment: scene.environmentIntensity }
  const INDOOR = new THREE.Color(0xffdcb8)
  const NIGHT_VIEW = new THREE.Color(0x27324c)
  const DAY_VIEW = new THREE.Color(0xffffff)
  const BASE_LIGHT = { sun: sun.color.clone(), sky: hemi.color.clone(), ground: hemi.groundColor.clone() }
  // Lighting presets share the daylight curve: auto follows the city's clock, golden and overcast
  // hold a fixed mood, and night forces the dark end so screens, lamps and tags carry the room.
  const PRESETS = {
    auto: { sun: BASE_LIGHT.sun, sky: BASE_LIGHT.sky, ground: BASE_LIGHT.ground, sunScale: 1, hemiScale: 1, envScale: 1, bakeScale: 1 },
    golden: { sun: new THREE.Color(0xffc07c), sky: new THREE.Color(0xffd3ae), ground: new THREE.Color(0x8b6b56), sunScale: 1.08, hemiScale: 0.9, envScale: 0.92, bakeScale: 0.95, fixed: true },
    overcast: { sun: new THREE.Color(0xe7f0ff), sky: new THREE.Color(0xdfe8f2), ground: new THREE.Color(0x9aa5ad), sunScale: 0.3, hemiScale: 1.25, envScale: 1.15, bakeScale: 1.05, fixed: true },
    night: { sun: new THREE.Color(0x8fa8df), sky: new THREE.Color(0x8ba1cf), ground: new THREE.Color(0x53627e), sunScale: 0.12, hemiScale: 0.8, envScale: 0.62, bakeScale: 0.35, dark: true },
  }
  let localTime = 'America/New_York'
  let followTime = false
  let daylight = 1
  let lighting = 'auto'
  let lastLighting = ''
  const applyDaylight = (force = false) => {
    const preset = PRESETS[lighting] ?? PRESETS.auto
    const d = preset.dark ? 0 : preset.fixed ? 1 : followTime ? daylightAt(localTime) : 1
    if (d === daylight && lighting === lastLighting && !force) return
    daylight = d
    lastLighting = lighting
    const warm = lighting === 'golden' ? 1 : lighting === 'auto' && followTime ? warmthAt(localTime) : 0
    sun.color.copy(preset.sun).lerp(gradeColor.setHex(grade.sun), 0.28).lerp(gradeColor.setHex(grade.warm), warm * 0.55)
    hemi.color.copy(INDOOR).lerp(preset.sky, d).lerp(gradeColor.setHex(grade.sky), 0.24)
    hemi.groundColor.copy(preset.ground).lerp(gradeColor.setHex(grade.ground), 0.2)
    sun.intensity = DAY.sun * preset.sunScale * d * (1 + warm * 0.08)
    hemi.intensity = DAY.hemi * preset.hemiScale * (0.7 + 0.3 * d)
    scene.environmentIntensity = DAY.environment * preset.envScale * (0.6 + 0.4 * d)
    for (const m of bakedMaterials) m.lightMapIntensity = LIGHTMAP_SCALE * Math.PI * preset.bakeScale * (0.35 + 0.65 * d)
    for (const view of [streetView, activeInterior?.view]) view?.color.copy(NIGHT_VIEW).lerp(DAY_VIEW, d)
    document.documentElement.style.setProperty('--daylight', String(d))
    document.documentElement.style.setProperty('--warmth', String(warm))
    document.documentElement.classList.toggle('dim', d < 1)
    sun.shadow.needsUpdate = true
  }

  // The optional Christmas tree, built the first time it is shown and moved to each office's
  // own clear corner (hubs.js `tree`) when the office changes.
  let tree = null
  cleanups.push(() => {
    tree?.group.removeFromParent()
    tree?.dispose()
  })
  let showTree = false
  let spot = hubById(DEFAULT_HUB).tree
  const placeTree = () => {
    if (showTree && !tree) {
      tree = createTree()
      scene.add(tree.group)
    }
    if (!tree) return
    tree.group.visible = showTree
    tree.group.position.set(spot[0], 0, spot[1])
    sun.shadow.needsUpdate = true
  }

  // Battery saver and a slow device both trade image quality for time: saver drops ambient
  // occlusion and renders at 1x pixels; `degraded` (raised by the render loop) does it in steps.
  let saver = false
  let degraded = 0
  let pipeline = buildPipeline(renderer, scene, camera, true)
  cleanups.push(() => pipeline.dispose())
  const applyQuality = () => {
    renderer.setPixelRatio(saver || degraded >= 2 ? 1 : FULL_PIXEL_RATIO)
    pipeline.dispose()
    pipeline = buildPipeline(renderer, scene, camera, !saver && degraded < 1)
    if (active) pipeline.render()
  }

  // Name tags: one pill per agent, pinned above the head every frame by a thin stem. When pills
  // would overlap, the less urgent ones rise above the others on longer stems: the selected
  // agent and anyone who needs you stay closest to their heads.
  const tagLayer = document.createElement('div')
  tagLayer.className = 'tags'
  host.appendChild(tagLayer)
  cleanups.push(() => tagLayer.remove())
  const tags = new Map() // key -> { tag, agent, w, h }
  let tagMode = 'all'
  let tagLabel = 'agent'
  let selectedKey = null
  const URGENCY = { blocked: 1, waiting: 1, working: 2, done: 3 }
  const STEM = 7 // px from the head to the bottom of an unmoved pill
  const entryOf = new WeakMap() // tag element -> entry, for size updates
  const sizes = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize: [box] } of entries) {
      const entry = entryOf.get(target)
      if (entry) (entry.w = box.inlineSize), (entry.h = box.blockSize)
    }
  })
  cleanups.push(() => sizes.disconnect())
  const viewOf = ({ agent }) => {
    if (agent.key === 'you') {
      return { ...agent, main: 'You', sub: 'The CEO', ceo: true }
    }
    const [main, sub] = tagText(agent, tagLabel)
    return { state: agent.state, kind: agent.kind, label: agent.label, project: agent.project, workspace: agent.workspace, main, sub, title: agent.title }
  }
  const syncTags = (agents) => {
    const live = new Set(agents.map((a) => a.key))
    for (const [key, entry] of tags) {
      if (live.has(key)) continue
      sizes.unobserve(entry.tag.el)
      entry.tag.el.remove()
      tags.delete(key)
    }
    for (const agent of agents) {
      let entry = tags.get(agent.key)
      if (!entry) {
        entry = { tag: createTag(), w: 0, h: 0, state: agent.state }
        const { el } = entry.tag
        el.addEventListener('animationend', (e) => e.animationName === 'alert' && el.classList.remove('alert'))
        entryOf.set(el, entry)
        tagLayer.appendChild(el)
        sizes.observe(el)
        tags.set(agent.key, entry)
      }
      // Flash only when the agent enters a needs-you state.
      if (needsYou(agent.state) && !needsYou(entry.state)) entry.tag.el.classList.add('alert')
      entry.state = agent.state
      entry.agent = agent
      entry.tag.el.classList.toggle('selected', agent.key === selectedKey)
      entry.tag.set(viewOf(entry))
    }
  }
  const anchor = new THREE.Vector3()
  const placeTags = () => {
    // The host's size as last fitted; reading clientWidth here would force a layout every frame.
    const w = framedWidth
    const h = framedHeight
    const shown = []
    for (const [key, entry] of tags) {
      const { el } = entry.tag
      const head = cast.head(key)
      const p = head && anchor.copy(head).setY(head.y + 0.24).project(camera)
      const visible = Boolean(p) && !(tagMode === 'active' && entry.agent.state === 'done') && p.z <= 1 && Math.abs(p.x) <= 1.2 && Math.abs(p.y) <= 1.2
      if (el.hidden === visible) el.hidden = !visible
      if (!visible) continue
      if (!entry.w) (entry.w = el.offsetWidth), (entry.h = el.offsetHeight)
      const rank = key === selectedKey ? 0 : URGENCY[entry.agent.state] ?? 3
      shown.push({ entry, rank, x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h })
    }
    // Most urgent first, then nearest the bottom of the view; each later pill steps up past any
    // pill already placed that it would cover.
    shown.sort((a, b) => a.rank - b.rank || b.y - a.y)
    const placed = []
    for (const item of shown) {
      const { entry, x, y } = item
      const left = Math.min(Math.max(4, x - entry.w / 2), w - 4 - entry.w)
      let top = y - STEM - entry.h
      for (let moved = true; moved; ) {
        moved = false
        for (const other of placed) {
          if (left < other.left + other.w + 3 && left + entry.w + 3 > other.left && top < other.top + other.h + 2 && top + entry.h + 2 > other.top) {
            top = other.top - entry.h - 3
            moved = true
          }
        }
      }
      placed.push({ left, top, w: entry.w, h: entry.h })
      // Write to the DOM only when the pill actually moved, so idle frames cost no style work.
      const place = `${Math.round(left)},${Math.round(top)},${Math.round(y - top - entry.h)},${Math.round(x - left)},${item.rank}`
      if (place === entry.place) continue
      entry.place = place
      const { style } = entry.tag.el
      style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
      style.setProperty('--stem', `${Math.round(y - top - entry.h)}px`)
      style.setProperty('--stem-x', `${Math.round(x - left)}px`)
      style.zIndex = String(10 - item.rank)
    }
  }

  const games = createGames(scene, cast)
  // What a change of state looks like: a cheer when a task finishes, a wave when an agent needs
  // you, both arms up when it is blocked.
  let team
  const GESTURE_FOR = { done: 'cheer', waiting: 'wave', blocked: 'distress' }
  const react = (agent, before) => {
    if (before && before !== agent.state && GESTURE_FOR[agent.state]) cast.gesture(agent.key, GESTURE_FOR[agent.state])
  }

  // Desk assignment: an agent keeps its desk; new agents take the first free desk.
  const seatOf = new Map()
  let agentsByKey = new Map()
  let synced = false
  // The wall boards need a compact, stable view of the team. Needs-you agents come first, oldest
  // first, so the queue reads the same as the bar's "need you" cycle.
  const boardView = ({ live, needs, working, done, incomplete }) => {
    const counts = new Map()
    for (const a of live) {
      const name = a?.project || a?.workspace || 'No workspace'
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    const projects = [...counts]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    return {
      needs,
      incomplete,
      working: working.length,
      done: done.length,
      projects,
    }
  }
  const setAgents = (next, switchingPreview = false) => {
    team = next
    const agents = team.live
    const previous = agentsByKey
    agentsByKey = new Map(agents.map((a) => [a.key, a]))
    for (const [key, desk] of seatOf) {
      if (agentsByKey.has(key)) continue
      seatOf.delete(key)
      desk.agent = null
    }
    for (const agent of agents) {
      if (seatOf.has(agent.key)) continue
      const free = desks.find((d) => !d.agent)
      if (!free) continue
      free.agent = agent.key
      seatOf.set(agent.key, free)
    }
    for (const desk of desks) {
      const agent = desk.agent ? agentsByKey.get(desk.agent) : null
      desk.show(agent?.state ?? 'empty', agent)
      desk.personalize(desk.agent, agent?.kind, agent?.style)
    }
    // People are placed on the first sync and walk for every change after it.
    castRoster = new Map(agents.map((a) => [a.key, { key: a.key, state: a.state, desk: seatOf.get(a.key) ?? null, workspace: a.workspace, kind: a.kind, style: a.style }]))
    castRoster.set(CEO.key, CEO)
    // Never animate departures across the boundary between real and sample agents.
    if (switchingPreview) cast.clearAgents(CEO.key)
    cast.sync(castRoster.values(), !synced, team.offline)
    if (synced) for (const agent of agents) react(agent, previous.get(agent.key)?.state)
    synced = true
    syncTags([...agents, CEO_TAG])
    activeInterior?.setBoardView(boardView(team))
  }

  // Fit the occupied floor at every width; only the outer edges of the brick facade can bleed.
  let fps = 30
  const { left, right, front, back, height: wallHeight, facadeBottom } = layout.room
  const screenRight = new THREE.Vector3()
  const screenUp = new THREE.Vector3()
  const corner = new THREE.Vector3()
  let framedWidth = 0
  let framedHeight = 0
  let cameraMode = 'auto'
  let city = true
  let framedCamera
  let framedCity
  // The fitted camera is kept as a base; focus eases its view centre toward a person's head and
  // narrows the orthographic frustum. Reduced motion jumps straight to the final view.
  const FOCUS_ZOOM = 2.1
  const basePosition = new THREE.Vector3()
  const focusTarget = new THREE.Vector3()
  let baseCenterRight = 0
  let baseCenterUp = 0
  let baseTop = 1
  let baseRight = 1
  let focusKey = null
  let focusAmount = 0
  let panR = 0
  let panU = 0
  let userZoom = 1
  let focusSpeed = 5
  const applyFocus = () => {
    let right = baseCenterRight
    let up = baseCenterUp
    if (focusKey) {
      const head = cast.head(focusKey)
      if (head) focusTarget.copy(head)
      else if (seatOf.has(focusKey)) focusTarget.copy(seatOf.get(focusKey).seat.pelvis).setY(1)
      else focusTarget.set(0, 1, 0)
      focusTarget.y += 0.12
      right = THREE.MathUtils.lerp(baseCenterRight, focusTarget.dot(screenRight), focusAmount)
      up = THREE.MathUtils.lerp(baseCenterUp, focusTarget.dot(screenUp), focusAmount)
    }
    camera.position.copy(basePosition)
      .addScaledVector(screenRight, right - baseCenterRight + panR)
      .addScaledVector(screenUp, up - baseCenterUp + panU)
    const zoom = (1 + (FOCUS_ZOOM - 1) * focusAmount) * userZoom
    camera.top = baseTop / zoom
    camera.bottom = -camera.top
    camera.right = baseRight / zoom
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  const stepFocus = (dt) => {
    if (!focusKey && focusAmount === 0) return
    const wanted = focusKey ? 1 : 0
    focusAmount = REDUCED_MOTION || Math.abs(wanted - focusAmount) < 0.008
      ? wanted
      : focusAmount + (wanted - focusAmount) * Math.min(1, dt * focusSpeed)
    applyFocus()
  }
  const fit = () => {
    if (!active) return
    const w = Math.max(host.clientWidth, 1)
    const h = Math.max(host.clientHeight, 1)
    const resized = w !== framedWidth || h !== framedHeight
    if (!resized && cameraMode === framedCamera && city === framedCity) return
    framedCamera = cameraMode
    framedCity = city
    framedWidth = w
    framedHeight = h
    const aspect = w / h
    if (cameraMode === 'isometric') camera.position.copy(WIDE_VIEW)
    else if (cameraMode === 'overhead') camera.position.copy(SLIM_VIEW)
    else if (aspect < 0.8) {
      const slim = 1 - THREE.MathUtils.smoothstep(aspect, 0.58, 0.8)
      camera.position.lerpVectors(NARROW_VIEW, SLIM_VIEW, slim)
    } else {
      const wide = THREE.MathUtils.smoothstep(aspect, 0.8, 1.15)
      camera.position.lerpVectors(NARROW_VIEW, WIDE_VIEW, wide)
    }
    camera.position.setLength(VIEW_DISTANCE)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    screenRight.setFromMatrixColumn(camera.matrixWorld, 0)
    screenUp.setFromMatrixColumn(camera.matrixWorld, 1)
    const topEdge = corner.set(right + 0.2, wallHeight, back - 0.2).dot(screenUp)
    const bottomEdge = corner.set(left - 0.53, facadeBottom, front + 0.53).dot(screenUp)
    const leftEdge = corner.set(layout.kitchen.x0 - 0.12, 0, back).dot(screenRight)
    const rightEdge = corner.set(right + 0.2, 0, front - 0.5).dot(screenRight)
    const frameWidth = rightEdge - leftEdge
    const frameHeight = topEdge - bottomEdge
    const topInset = Math.min(city ? Math.max(FRAME_TOP, Math.min(CITY_FRAME_TOP, 0.195 * h)) : FRAME_TOP, h / 2)
    const gutter = Math.min(FRAME_GUTTER, w / 4, h / 4)
    const scale = Math.min((w - gutter) / frameWidth, (h - topInset - gutter) / frameHeight)
    if (resized) renderer.setSize(w, h, false)
    const height = h / scale
    const shiftR = (leftEdge + rightEdge + gutter / scale) / 2
    const shiftU = topEdge + (topInset - h / 2) / scale
    camera.position.addScaledVector(screenRight, shiftR).addScaledVector(screenUp, shiftU)
    basePosition.copy(camera.position)
    baseCenterRight = shiftR
    baseCenterUp = shiftU
    baseTop = height / 2
    baseRight = w / (2 * scale)
    applyFocus()
    // Size for the highest projected end of the facade, not just the point nearest the camera.
    // Its final row continues out of the viewport rather than leaving a floating corner.
    const facadeEnds = Math.max(
      corner.set(right + 0.2, facadeBottom, front + 0.5).dot(screenUp),
      corner.set(left - 0.5, facadeBottom, back - 0.2).dot(screenUp),
    )
    const visibleBottom = topEdge - (h - topInset) / scale
    extraStoreys = THREE.MathUtils.clamp(Math.ceil((facadeEnds - visibleBottom) / (screenUp.y * storeyHeight)), 0, MAX_EXTRA_STOREYS)
    const facade = activeInterior?.facade ?? newYorkFacade
    facade.show(extraStoreys)
    // Resizing clears the drawing buffer; repaint before the next throttled animation frame.
    placeTags()
    pipeline.render()
  }

  // Picking, hover inspect, drag to pan, wheel to zoom, double-click to reset the view.
  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  let down = null
  let dragged = false
  let lastHover = 0
  const infoFor = (key, desk) => {
    const agent = key === 'you' ? CEO_TAG : key && agentsByKey.get(key)
    return desk && !agent
      ? { key: null, desk, state: 'empty', title: 'Empty desk' }
      : agent && { key, desk, title: agent.title, label: agent.label, workspace: agent.workspace, branch: agent.branch, state: agent.state, since: agent.since }
  }
  const targetAt = (event) => {
    const rect = renderer.domElement.getBoundingClientRect()
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(pointer, camera)
    const person = cast.pick(raycaster)
    if (person) return infoFor(person, desks.indexOf(seatOf.get(person)) + 1 || null)
    const hit = raycaster.intersectObjects(pickableDesks.map((d) => d.hit))[0]
    const desk = hit ? pickableDesks.find((d) => d.hit === hit.object) : null
    return desk ? infoFor(desk.agent, desks.indexOf(desk) + 1 || null) : null
  }
  renderer.domElement.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY }
    dragged = false
  })
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (down) {
      const dx = e.clientX - down.x
      const dy = e.clientY - down.y
      if (Math.hypot(dx, dy) > 6) dragged = true
      if (dragged) {
        const rect = renderer.domElement.getBoundingClientRect()
        panR -= dx * (camera.right - camera.left) / Math.max(1, rect.width)
        panU += dy * (camera.top - camera.bottom) / Math.max(1, rect.height)
        down = { x: e.clientX, y: e.clientY }
        applyFocus()
      }
      return
    }
    const now = performance.now()
    if (onHover && now - lastHover > 60) {
      const info = targetAt(e)
      if (info) onHover({ ...info, x: e.clientX, y: e.clientY })
      else onHover(null)
    }
  })
  renderer.domElement.addEventListener('pointerleave', () => onHover?.(null))
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down) return
    const moved = dragged || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6
    down = null
    if (moved) return
    const target = targetAt(e)
    if (target?.key) return onPick(target.key)
    if (target?.desk) {
      const desk = pickableDesks[target.desk - 1]
      return onPick(desk?.agent ?? null)
    }
    onPick(null)
  })
  renderer.domElement.addEventListener('wheel', (e) => {
    e.preventDefault()
    userZoom = THREE.MathUtils.clamp(userZoom * (e.deltaY > 0 ? 0.92 : 1.08), 0.5, 3)
    applyFocus()
  }, { passive: false })
  renderer.domElement.addEventListener('dblclick', () => {
    panR = panU = 0
    userZoom = 1
    focusKey = null
    applyFocus()
    onPick(null)
  })

  // People always breathe and fidget, so the office renders continuously, but only as fast as
  // the motion needs: 30 fps while someone walks, sits or stands, 15 fps while everyone just
  // idles in place. Battery saver halves both. Idle bodies barely move their shadows, so the
  // shadow map is then redrawn on every third frame only.
  let last = performance.now()
  let pending = 0
  let idleFrames = 0
  // Adaptive quality: when display frames keep arriving much later than the frame rate needs for
  // seconds on end, the device cannot keep up; drop ambient occlusion first, then render at 1x
  // pixels. Quality never steps back up in a session, so it cannot oscillate.
  let lag = 1000 / 60
  let slowFor = 0
  let steppedAt = 0
  const frame = (now) => {
    if (!active) return
    const gap = now - last
    pending += Math.min(0.1, gap / 1000)
    last = now
    // Gaps over 250 ms are a paused or throttled window (hidden, occluded), not a slow device.
    if (gap > 250) lag = 1000 / 60
    else lag += (gap - lag) * 0.1
    slowFor = gap <= 250 && !saver && degraded < 2 && lag > 1500 / fps ? slowFor + gap : 0
    if (slowFor > 3000 && now - steppedAt > 10000) {
      degraded++
      steppedAt = now
      slowFor = 0
      console.info(`[hq] the office is drawing slowly; ${degraded === 1 ? 'ambient occlusion off' : 'rendering at 1x pixels'}`)
      applyQuality()
    }
    const moving = cast.moving || games.active
    // A few ms of slack, so the cap lands on whole display frames instead of skipping one more.
    if (pending < 1 / (moving ? fps : fps / 2) - 0.004) return
    const dt = pending
    pending = 0
    cast.update(dt)
    games.update(now)
    stepFocus(dt)
    weather?.tick(now)
    for (const desk of desks) desk.tick(now)
    if (tree?.group.visible) tree.tick(now)
    placeTags()
    idleFrames = moving ? 0 : idleFrames + 1
    if (idleFrames % 3 === 0) sun.shadow.needsUpdate = true
    pipeline.render()
  }
  // Stop drawing entirely while the panel is not on screen (another sidebar panel in front, or
  // collapsed to nothing); the office picks up where it left off when it shows again.
  let running = false
  const run = (on) => {
    if (on === running) return
    running = on
    last = performance.now()
    lag = 1000 / 60
    slowFor = 0
    pending = 0
    renderer.setAnimationLoop(on ? frame : null)
  }
  const onScreen = new IntersectionObserver((entries) => run(active && entries.at(-1).isIntersecting))
  const resize = new ResizeObserver(fit)
  let clock
  const setActive = (on) => {
    if (active === on) return
    active = on
    if (on) {
      applyDaylight(true)
      clock = setInterval(applyDaylight, 60000)
      fit()
      resize.observe(host)
      onScreen.observe(host)
      run(true)
    } else {
      ++hubRequest
      down = null
      run(false)
      clearInterval(clock)
      resize.disconnect()
      onScreen.disconnect()
    }
  }
  cleanups.push(() => setActive(false))

  return {
    setActive,
    setAgents,
    photograph(g, angle) {
      // Render only the scene, synchronously, so no roster update can race redaction.
      const shot = camera.clone()
      const { width, height } = g.canvas
      if (angle !== 'current') {
        shot.position.copy(angle === 'top' ? SLIM_VIEW : WIDE_VIEW).setLength(VIEW_DISTANCE)
        shot.lookAt(0, 0, 0)
        shot.updateMatrixWorld()
        const bounds = new THREE.Box3(
          new THREE.Vector3(layout.kitchen.x0 - 0.5, -0.5, back - 0.5),
          new THREE.Vector3(right + 0.5, wallHeight, front + 0.5),
        ).applyMatrix4(shot.matrixWorldInverse)
        const size = bounds.getSize(new THREE.Vector3())
        const center = bounds.getCenter(new THREE.Vector3())
        shot.translateX(center.x)
        shot.translateY(center.y - 0.65)
        shot.top = Math.max(size.y, size.x * height / width) * 0.56
      } else shot.top = Math.max(camera.top, camera.right * height / width)
      shot.bottom = -shot.top
      shot.right = shot.top * width / height
      shot.left = -shot.right
      shot.updateProjectionMatrix()
      const ratio = renderer.getPixelRatio()
      try {
        withHiddenScreens(desks, activeInterior, () => {
          renderer.setDrawingBufferSize(width, height, 1)
          renderer.render(scene, shot)
          g.drawImage(renderer.domElement, 0, 0)
        })
      } finally {
        renderer.setDrawingBufferSize(framedWidth, framedHeight, ratio)
        pipeline.render()
      }
    },
    deskOf: (key) => (seatOf.has(key) ? desks.indexOf(seatOf.get(key)) + 1 : null),
    setHub,
    select(key, cinematic = false) {
      selectedKey = key
      focusKey = key
      focusSpeed = cinematic ? 1.7 : 5
      tagLayer.classList.toggle('focused', Boolean(key))
      for (const [k, entry] of tags) entry.tag.el.classList.toggle('selected', k === key)
      if (!key) {
        panR = panU = 0
        userZoom = 1
      }
      if (REDUCED_MOTION) {
        focusAmount = key ? 1 : 0
        applyFocus()
      }
    },
    setOptions(o) {
      if ('ceoAvatar' in o) cast.setExecutiveAvatar(o.ceoAvatar)
      if ('tags' in o) {
        tagMode = o.tags
        tagLayer.hidden = tagMode === 'off'
      }
      if ('tagLabel' in o) {
        tagLabel = o.tagLabel
        for (const entry of tags.values()) entry.tag.set(viewOf(entry))
      }
      if ('breaks' in o) {
        cast.setBreaks(o.breaks)
        if (synced) cast.sync(castRoster.values(), false)
      }
      if ('camera' in o) cameraMode = o.camera
      if ('city' in o) city = o.city
      if ('tree' in o && o.tree !== showTree) {
        showTree = o.tree
        placeTree()
      }
      if ('daylight' in o && o.daylight !== followTime) {
        followTime = o.daylight
        applyDaylight(true)
      }
      if ('wing' in o) cast.setWing(o.wing)
      if ('lighting' in o && o.lighting !== lighting) {
        lighting = o.lighting
        applyDaylight(true)
      }
      if ('weather' in o && o.weather !== showWeather) {
        showWeather = o.weather
        buildWeather()
      }
      fit()
      if ('saver' in o && o.saver !== saver) {
        saver = o.saver
        fps = saver ? 15 : 30
        applyQuality()
      }
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Assets

async function loadKit(renderer, manager, ownRoot, ownTexture, signal) {
  const textures = new THREE.TextureLoader(manager)
  const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
  const anisotropy = renderer.getMaxAnisotropy()
  const model = async (path, shadows = true) => {
    const { scene } = await gltf.loadAsync(path)
    ownRoot(scene)
    scene.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = shadows
    })
    return scene
  }
  const [room, surround, props, chair, lightmap, surroundLightmap, skyline] = await Promise.all([
    model('./assets/office/room.gltf', false),
    model('./assets/office/surround.gltf', false),
    model('./assets/office/props.gltf'),
    model('./assets/models/task_chair.gltf'),
    textures.loadAsync('./assets/office/lightmap.jpg').then(ownTexture),
    textures.loadAsync('./assets/office/surround_lightmap.jpg').then(ownTexture),
    new THREE.ImageLoader(manager).loadAsync('./assets/cities/new-york.svg'),
  ])
  signal.throwIfAborted()
  // Each baked group's lightmap rides its second UV set, in glTF's orientation.
  const bakeLit = (group, map) => {
    map.channel = 1
    map.flipY = false
    map.colorSpace = THREE.SRGBColorSpace
    group.traverse((o) => {
      if (!o.isMesh) return
      for (const m of [o.material].flat()) {
        m.lightMap = map
        m.lightMapIntensity = LIGHTMAP_SCALE * Math.PI
        m.envMapIntensity = 0.35
        if (m.map) m.map.anisotropy = anisotropy
      }
    })
  }
  bakeLit(room, lightmap)
  bakeLit(surround, surroundLightmap)
  const sky = ownTexture(cityTexture(skyline))
  sky.anisotropy = anisotropy
  return {
    gltf,
    room,
    surround,
    props,
    chair,
    sky,
    screens: [0, 1, 2].map((seed) => ownTexture(screenTexture(seed, anisotropy))),
    glow: ownTexture(glowTexture()),
    deskSignal: {
      geometry: new THREE.BoxGeometry(0.033, 0.016, 1.24),
      material: new THREE.MeshStandardMaterial({ color: 0x2e8aff, emissive: 0x2070ef, emissiveIntensity: 1.6 }),
    },
  }
}

// An editor and terminal with no readable text: blocks of syntax colour, as a screen reads from
// a few metres away.
function screenTexture(seed, anisotropy) {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 576
  const g = canvas.getContext('2d')
  let s = seed * 9301 + 49297
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280)
  g.fillStyle = '#16181d'
  g.fillRect(0, 0, 1024, 576)
  g.fillStyle = '#1d2027'
  g.fillRect(0, 0, 190, 576)
  g.fillStyle = '#101216'
  g.fillRect(190, 400, 834, 176)
  const palette = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#c0caf5', '#7dcfff', '#c0caf5']
  for (let y = 28; y < 390; y += 17) {
    let x = 214 + Math.floor(rand() * 4) * 22
    const words = 1 + Math.floor(rand() * 6)
    for (let i = 0; i < words && x < 980; i++) {
      const w = 18 + rand() * 90
      g.fillStyle = palette[Math.floor(rand() * palette.length)]
      g.globalAlpha = 0.85
      g.fillRect(x, y, w, 7)
      x += w + 9
    }
  }
  g.globalAlpha = 0.6
  for (let y = 26; y < 560; y += 22) {
    g.fillStyle = '#5a6072'
    g.fillRect(22, y, 50 + rand() * 100, 7)
  }
  for (let y = 420; y < 560; y += 16) {
    g.fillStyle = rand() > 0.8 ? '#9ece6a' : '#a9b1d6'
    g.fillRect(212, y, 120 + rand() * 520, 6)
  }
  g.globalAlpha = 1
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  return texture
}

function glowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const g = canvas.getContext('2d')
  const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.45)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gradient
  g.fillRect(0, 0, 128, 128)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// ---------------------------------------------------------------------------------------------
// Building

// Repeat the authored bay downward only where visible. Copies share the source textures and
// geometry; instanced copies own just their per-storey instance buffers.
function extendFacade(source, storeyHeight) {
  const copies = []
  return {
    show(count) {
      while (copies.length < count) {
        const storey = source.clone(true)
        storey.name = `Facade below office ${copies.length + 1}`
        storey.position.y -= (copies.length + 1) * storeyHeight
        source.parent.add(storey)
        copies.push(storey)
      }
      for (let i = 0; i < copies.length; i++) copies[i].visible = i < count
    },
    dispose() {
      for (const storey of copies) {
        storey.removeFromParent()
        storey.traverse((mesh) => {
          if (mesh.isInstancedMesh) mesh.dispose()
        })
      }
      copies.length = 0
    },
  }
}

// New York's skyline art, the same picture
// the DOM shows above the building, on one plane just outside the street wall. Like the other
// hubs' windows, the picture spans the street wall's length and the windows' height; the plane
// is sized so that from the camera it only ever shows through the windows.
function buildOutside(scene, kit, layout) {
  const { right, front, back } = layout.room
  const { sill, head } = layout.windows
  const tall = head - sill

  const OUT = 0.5 // metres beyond the inner face of the street wall
  const span = { y0: -0.25, y1: 2.45, z0: back, z1: front - 0.5 } // stops short of the open front end
  const w = span.z1 - span.z0
  const h = span.y1 - span.y0
  kit.sky.repeat.set(1, h / tall)
  kit.sky.offset.set(0, -(sill - span.y0) / tall)
  const street = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: kit.sky, toneMapped: false }))
  street.rotation.y = -Math.PI / 2
  street.position.set(right + OUT, (span.y0 + span.y1) / 2, (span.z0 + span.z1) / 2)
  scene.add(street)
  return street.material
}

// A city's skyline art over a daytime sky, as a texture for the view out of the windows.
function cityTexture(image) {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d')
  const sky = ctx.createLinearGradient(0, 0, 0, canvas.height)
  sky.addColorStop(0, '#a9c4d9')
  sky.addColorStop(0.63, '#e0e7e9')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// The same city art used in the DOM, sliced into the actual street-facing window bays.
function buildHubWindows(group, room, windows, image) {
  const texture = cityTexture(image)
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
  const { right, front, back } = room
  const { centres, width, sill, head } = windows
  const geometries = []
  const height = head - sill
  const span = front - back
  for (const z of centres) {
    const geometry = new THREE.PlaneGeometry(width, height)
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setX(i, (z - width / 2 - back + width * uv.getX(i)) / span)
    geometries.push(geometry)
    const view = new THREE.Mesh(geometry, material)
    view.rotation.y = -Math.PI / 2
    view.position.set(right + 0.105, (head + sill) / 2, z)
    group.add(view)
  }
  return {
    view: material,
    dispose() {
      for (const geometry of geometries) geometry.dispose()
      material.dispose()
      texture.dispose()
    },
  }
}

// One transparent canvas painted over the window bays. Rain and snow are redrawn at about 11 fps;
// the gentle sun wash is painted once. No extra lights or post-processing are involved.
function drawWeather(canvas, type, now) {
  const g = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  g.clearRect(0, 0, w, h)
  if (type === 'sun') {
    const light = g.createRadialGradient(w * 0.78, h * 0.2, 0, w * 0.78, h * 0.2, h * 1.05)
    light.addColorStop(0, 'rgba(255,227,163,0.34)')
    light.addColorStop(0.45, 'rgba(255,215,150,0.12)')
    light.addColorStop(1, 'rgba(255,215,150,0)')
    g.fillStyle = light
    g.fillRect(0, 0, w, h)
    return
  }
  if (type === 'rain') {
    g.strokeStyle = 'rgba(214,233,255,0.38)'
    g.lineWidth = 1.4
    for (let i = 0; i < 110; i++) {
      const x = (i * 137.5 + now * 0.062) % w
      const y = (i * 83 + now * 0.42) % (h + 28) - 14
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x - 7, y + 19)
      g.stroke()
    }
    return
  }
  g.fillStyle = 'rgba(248,251,255,0.72)'
  for (let i = 0; i < 80; i++) {
    const x = (i * 97 + Math.sin(now / 900 + i) * 17 + w) % w
    const y = (i * 53 + now * 0.035) % (h + 20) - 10
    g.beginPath()
    g.arc(x, y, 1.2 + (i % 3) * 0.65, 0, Math.PI * 2)
    g.fill()
  }
}

function createWeatherOverlay(scene, room, windows, type, material, offset) {
  const texture = material.map
  drawWeather(texture.image, type, 0)
  texture.needsUpdate = true
  const group = new THREE.Group()
  const geometries = []
  const { right, back, front } = room
  const { centres, width, sill, head } = windows
  const height = head - sill
  const span = front - back
  for (const z of centres) {
    const geometry = new THREE.PlaneGeometry(width, height)
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setX(i, (z - width / 2 - back + width * uv.getX(i)) / span)
    geometries.push(geometry)
    const pane = new THREE.Mesh(geometry, material)
    pane.rotation.y = -Math.PI / 2
    pane.position.set(right + offset, (head + sill) / 2, z)
    group.add(pane)
  }
  scene.add(group)
  let drawn = 0
  return {
    group,
    tick(now) {
      if (REDUCED_MOTION || !group.visible || type === 'sun' || now - drawn < 90) return
      drawn = now
      drawWeather(texture.image, type, now)
      texture.needsUpdate = true
    },
    dispose() {
      group.removeFromParent()
      for (const geometry of geometries) geometry.dispose()
    },
  }
}

// A screen-sized card: the agent's task and status, drawn as unreadable editor blocks plus a few
// readable words. Updated only when the seated agent or their state changes.
function drawDeskScreen(canvas, agent) {
  const g = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  g.fillStyle = '#141821'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#1c222e'
  g.fillRect(0, 0, 120, h)
  g.fillRect(0, h - 100, w, 100)
  if (!agent) return
  const tint = agent.state === 'waiting' ? '#ffad4d' : agent.state === 'blocked' ? '#e86148' : agent.state === 'done' ? '#aeb9c6' : '#7aa2f7'
  g.fillStyle = tint
  g.fillRect(0, 0, w, 8)
  g.fillStyle = '#e9edf5'
  g.font = '600 30px system-ui, sans-serif'
  g.fillText((agent.label || agent.kind || 'Agent').slice(0, 26), 20, 52, w - 40)
  g.fillStyle = '#a9b8cd'
  g.font = '22px system-ui, sans-serif'
  g.fillText((agent.title || 'Idle').slice(0, 40), 20, 88, w - 40)
  g.fillStyle = '#778398'
  g.fillRect(138, 126, w - 172, 14)
  for (let y = 156; y < h - 106; y += 26) {
    const width = 90 + ((y * 37) % (w - 280))
    g.fillStyle = y % 3 ? '#53627a' : tint
    g.fillRect(138, y, Math.min(width, w - 170), 7)
  }
  g.fillStyle = tint
  g.font = '600 20px monospace'
  g.fillText(agent.state === 'working' ? 'WORKING' : agent.state === 'done' ? 'DONE' : 'NEEDS YOU', 20, h - 58)
}

// Live light for what moves: people, their chairs, the plants. It matches the bake: daylight from
// the window corner and soft fill from the room. Returns the sun, whose shadow map the render
// loop refreshes only as often as people move, and the room's fill light.
function buildLight(scene, layout) {
  const hemi = new THREE.HemisphereLight(0xf4f1ea, 0x9a8f80, 1.1)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xfff3e2, 1.6)
  sun.position.set(15, 12, -11)
  sun.target.position.set(0, 0, -1.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.autoUpdate = false
  sun.shadow.needsUpdate = true
  const { left, right, front, back } = layout.room
  Object.assign(sun.shadow.camera, { left: left - 2, right: right + 2, top: front + 4, bottom: back - 4, near: 1, far: 60 })
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.025
  scene.add(sun, sun.target)
  return { sun, hemi }
}

// The live parts of one place at a bench (the rest is in the baked room): the screen's picture,
// the desk lamp's glow, whose amber means the agent needs you, and the task chair. The lamp is
// an emissive bulb and an additive pool of light on the desktop, not a real light: twelve point
// lights would be shaded on every pixel of the room every frame, even while switched off.
function buildDesk(scene, kit, desk, at) {
  const group = new THREE.Group()
  const seat = { pelvis: new THREE.Vector3(), yaw: 0 }
  scene.add(group)
  const chairs = CHAIR(desk.seatX)

  const screenCanvas = Object.assign(document.createElement('canvas'), { width: 512, height: 288 })
  const screenTexture = new THREE.CanvasTexture(screenCanvas)
  screenTexture.colorSpace = THREE.SRGBColorSpace
  const screenMaterial = new THREE.MeshStandardMaterial({
    color: 0x050506,
    roughness: 0.22,
    metalness: 0,
    emissive: 0xffffff,
    emissiveMap: screenTexture,
    emissiveIntensity: 0,
  })
  for (const s of desk.screens) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), screenMaterial)
    screen.rotation.y = -Math.PI / 2
    screen.position.set(s.x - 0.002, s.y, s.z)
    group.add(screen)
  }

  const lamp = desk.lamp
  const bulb = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffa64d, emissiveIntensity: 0 })
  const glowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.06, 24), bulb)
  glowDisc.rotation.x = Math.PI / 2
  glowDisc.position.set(lamp.x, lamp.y - 0.002, lamp.z)
  group.add(glowDisc)

  // Soft light spill on the desktop under the screen and the lamp.
  const card = (color, size, x, z) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map: kit.glow, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    )
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(x, 0.7515, z)
    group.add(mesh)
    return mesh
  }
  const spill = card(0x9cc4ff, 0.9, 0.02, 0)
  const pool = card(0xffa54a, 0.6, lamp.x, lamp.z)

  // A note card beside the keyboard makes the needs-you states readable even with tags hidden.
  const noteMaterial = new THREE.MeshBasicMaterial({ color: 0xffad4d, transparent: true, opacity: 0, depthWrite: false })
  const note = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.13), noteMaterial)
  note.rotation.x = -Math.PI / 2
  note.position.set(lamp.x - 0.3, 0.7555, lamp.z + 0.28)
  group.add(note)

  // Three small desk identities, chosen by a hash of the agent key. They share their materials,
  // so changing an occupant only recolours and toggles what is already built.
  const props = new THREE.Group()
  group.add(props)
  const accent = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 })
  const paper = new THREE.MeshStandardMaterial({ color: 0xe9e4d5, roughness: 0.9 })
  const leaf = new THREE.MeshStandardMaterial({ color: 0x4b7952, roughness: 0.85 })
  const piece = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    return mesh
  }
  const variants = []
  const mug = new THREE.Group()
  mug.add(piece(new THREE.CylinderGeometry(0.048, 0.042, 0.09, 14), accent, -0.21, 0.8, -0.32))
  mug.add(piece(new THREE.BoxGeometry(0.22, 0.018, 0.16), paper, -0.02, 0.762, -0.36))
  variants.push(mug)
  const plant = new THREE.Group()
  plant.add(piece(new THREE.CylinderGeometry(0.055, 0.04, 0.09, 14), accent, -0.16, 0.796, -0.34))
  plant.add(piece(new THREE.SphereGeometry(0.085, 12, 8), leaf, -0.16, 0.89, -0.34))
  variants.push(plant)
  const photo = new THREE.Group()
  photo.add(piece(new THREE.BoxGeometry(0.17, 0.016, 0.13), accent, -0.12, 0.765, -0.34))
  photo.add(piece(new THREE.BoxGeometry(0.13, 0.012, 0.09), paper, -0.12, 0.778, -0.34))
  variants.push(photo)
  for (const variant of variants) {
    variant.visible = false
    props.add(variant)
  }
  props.visible = false

  // Chairs share one instanced mesh per part (one draw each for every desk); a desk with its own
  // chair colour keeps a plain copy. `chair` is the pose node either way.
  const chair = new THREE.Object3D()
  group.add(chair)
  let chairSlot = -1
  if (desk.chairColor === undefined) chairSlot = kit.chairs.claim()
  else {
    const copy = kit.chair.clone(true)
    copy.traverse((part) => {
      if (!part.isMesh || Array.isArray(part.material)) return
      if (!/^(Back,|Seat upholstery,)/.test(part.material.name)) return
      part.material = part.material.clone()
      part.material.color.setHex(desk.chairColor)
    })
    chair.add(copy)
  }
  const localPelvis = new THREE.Vector3(desk.seatX, 0, 0.05)

  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.3, 1.4), new THREE.MeshBasicMaterial({ visible: false }))
  hit.position.set(-0.4, 0.65, 0)
  group.add(hit)
  // A strip at the back of the desktop marks the occupant's state even with name tags turned off.
  const signalMaterial = kit.deskSignal.material.clone()
  const signal = new THREE.Mesh(kit.deskSignal.geometry, signalMaterial)
  signal.position.set(0.412, 0.757, 0)
  group.add(signal)

  let look = LOOK.empty
  let screenKey = ''
  let propKey = null
  let move = null // the chair's current slide, if any
  const poseChair = (x, z, turn) => {
    chair.position.set(x, 0, z)
    chair.rotation.y = Math.PI / 2 + turn
    if (chairSlot < 0) return
    chair.updateMatrix()
    kit.chairs.set(chairSlot, chair.matrix, group.matrixWorld)
  }
  const place = {
    setPose({ x, z, yaw }) {
      group.position.set(x, 0, z)
      group.rotation.y = yaw
      group.updateMatrixWorld(true)
      group.localToWorld(seat.pelvis.copy(localPelvis))
      seat.yaw = yaw + Math.PI / 2
      this.chair('tucked')
    },
    group,
    hit,
    seat,
    agent: null,
    // Move the chair to a pose, after `delay` seconds and over `duration` seconds (0: at once).
    chair(mode, { delay = 0, duration = 0 } = {}) {
      const to = chairs[mode]
      if (!duration && !delay) {
        move = null
        return poseChair(to.x, to.z, to.turn)
      }
      const start = performance.now() + delay * 1000
      move = { from: { x: chair.position.x, z: chair.position.z, turn: chair.rotation.y - Math.PI / 2 }, to, start, end: start + duration * 1000 }
    },
    setScreenVisible(visible) { screenMaterial.visible = visible },
    personalize(key, kind = '', style) {
      const id = key && `${key}|${kind}|${style?.prop}|${style?.hue}`
      if (id === propKey) return
      propKey = id
      if (!key) {
        props.visible = false
        return
      }
      const hash = [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
      // The accent is the agent kind's colour, as on its name tag: Claude's desk reads as Claude's.
      accent.color.setHSL((Number(style?.hue) || (kind ? hueOf(kind) : hash % 360)) / 360, 0.44, 0.5)
      const chosen = style?.prop ? Number(style.prop) : hash % variants.length
      variants.forEach((variant, i) => (variant.visible = i === chosen))
      props.visible = true
    },
    show(state, agent = null) {
      look = LOOK[state] ?? LOOK.empty
      const key = agent ? `${agent.key}|${agent.label}|${agent.title}|${agent.state}` : ''
      if (key !== screenKey) {
        screenKey = key
        drawDeskScreen(screenCanvas, agent)
        screenTexture.needsUpdate = true
      }
      signal.visible = Boolean(look.signal)
      signalMaterial.color.setHex(look.signal)
      signalMaterial.emissive.setHex(look.signal)
      signalMaterial.emissiveIntensity = look.signal ? 1.6 : 0
      note.visible = Boolean(look.note)
      noteMaterial.color.setHex(look.note || 0xffffff)
      noteMaterial.opacity = look.note ? 0.92 : 0
      screenMaterial.emissive.setHex(look.tint)
      screenMaterial.emissiveIntensity = look.screen
      spill.visible = look.spill > 0
      spill.material.opacity = look.spill
      pool.visible = look.lamp > 0
      pool.material.opacity = look.lamp * 0.7
      bulb.emissiveIntensity = look.lamp * 14
    },
    tick(now) {
      if (move && now >= move.start) {
        const k = move.end > move.start ? THREE.MathUtils.smoothstep(now, move.start, move.end) : 1
        const { from, to } = move
        poseChair(from.x + (to.x - from.x) * k, from.z + (to.z - from.z) * k, from.turn + (to.turn - from.turn) * k)
        if (k >= 1) move = null
      }
      if (!look.pulse) return
      const k = 0.55 + 0.45 * Math.sin(now / 420)
      pool.material.opacity = 0.7 * k
      bulb.emissiveIntensity = 14 * k
      noteMaterial.opacity = 0.55 + 0.4 * k
    },
  }
  place.show('empty')
  place.setPose(at)
  return place
}

// One InstancedMesh per part of the chair model, with a slot per desk, so the chairs cost a few
// draws however many desks there are.
function createChairBatch(scene, source, capacity) {
  source.updateMatrixWorld(true)
  // Parts keep the model root's own transform, as a clone of it in a desk would.
  const parts = []
  source.traverse((object) => {
    if (!object.isMesh) return
    const mesh = new THREE.InstancedMesh(object.geometry, object.material, capacity)
    mesh.castShadow = object.castShadow
    mesh.receiveShadow = object.receiveShadow
    mesh.frustumCulled = false
    mesh.count = 0
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    scene.add(mesh)
    parts.push({ mesh, local: object.matrixWorld.clone() })
  })
  const world = new THREE.Matrix4()
  const instance = new THREE.Matrix4()
  let used = 0
  return {
    claim() {
      if (used >= capacity) throw new Error('more chairs than the batch holds')
      for (const { mesh } of parts) mesh.count = used + 1
      return used++
    },
    set(slot, chairMatrix, deskMatrix) {
      world.multiplyMatrices(deskMatrix, chairMatrix)
      for (const { mesh, local } of parts) {
        mesh.setMatrixAt(slot, instance.multiplyMatrices(world, local))
        mesh.instanceMatrix.needsUpdate = true
      }
    },
  }
}

// Mini-games: two people standing at a ping-pong table or a table football play rallies, with a
// ball between them; at the end of each one the winner cheers.
const GAMES = {
  pingpong: { per: 900, hits: [4, 9], top: 0.8, arc: 0.26, color: 0xffa94d },
  foosball: { per: 380, hits: [6, 12], top: 0.78, arc: 0, color: 0xfff6e8 },
}

function createGames(scene, cast) {
  const geometry = new THREE.SphereGeometry(0.024, 10, 8)
  const pool = Array.from({ length: 4 }, () => {
    const ball = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
    ball.visible = false
    ball.userData.busy = false
    scene.add(ball)
    return ball
  })
  const running = new Map() // table -> { ball, start, hits, quiet }
  const release = (state) => {
    state.ball.visible = false
    state.ball.userData.busy = false
  }
  const rally = (state, spec, at) => {
    state.start = at
    state.hits = spec.hits[0] + Math.floor(Math.random() * (spec.hits[1] - spec.hits[0] + 1))
  }
  return {
    get active() {
      return running.size > 0
    },
    update(now) {
      if (REDUCED_MOTION) return
      const tables = cast.games()
      const open = new Set(tables.map((table) => table.group))
      for (const [group, state] of running) {
        if (open.has(group)) continue
        release(state)
        running.delete(group)
      }
      for (const { group, kind, a, b } of tables) {
        const spec = GAMES[kind]
        let state = running.get(group)
        if (!state) {
          const ball = pool.find((candidate) => !candidate.userData.busy)
          if (!ball) continue
          ball.userData.busy = true
          ball.material.color.setHex(spec.color)
          state = { ball, start: 0, hits: 0, quiet: now + 800 }
          rally(state, spec, state.quiet)
          running.set(group, state)
        }
        if (now < state.quiet) {
          state.ball.visible = false
          continue
        }
        const t = (now - state.start) / spec.per
        const hit = Math.floor(t)
        if (hit >= state.hits) {
          cast.gesture((Math.random() < 0.5 ? a : b).key, 'cheer')
          state.ball.visible = false
          state.quiet = now + 4200
          rally(state, spec, state.quiet)
          continue
        }
        const f = t - hit
        const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
        const ux = (b.x - a.x) / length
        const uz = (b.z - a.z) / length
        let [x0, z0, x1, z1] = [a.x + ux * 0.55, a.z + uz * 0.55, b.x - ux * 0.55, b.z - uz * 0.55]
        if (kind === 'foosball') {
          // The pitch runs across the line between the players.
          const [mx, mz] = [(a.x + b.x) / 2, (a.z + b.z) / 2]
          ;[x0, z0, x1, z1] = [mx + uz * 0.5, mz - ux * 0.5, mx - uz * 0.5, mz + ux * 0.5]
        }
        const s = hit % 2 ? 1 - f : f
        const drift = Math.sin(hit * 2.1) * 0.18 // each shot lands a little differently
        state.ball.position.set(
          x0 + (x1 - x0) * s - uz * drift,
          spec.top + spec.arc * 4 * f * (1 - f),
          z0 + (z1 - z0) * s + ux * drift,
        )
        state.ball.visible = true
      }
    },
  }
}

// ---------------------------------------------------------------------------------------------
// Image: ambient occlusion for contact grounding (left out in battery saver, where it is the
// single most expensive pass), gentle bloom on screens and lamps.

function buildPipeline(renderer, scene, camera, withAO) {
  const pipeline = new THREE.RenderPipeline(renderer)
  const scenePass = pass(scene, camera)
  let prePass
  let aoPass
  if (withAO) {
    // Ambient occlusion is soft contact shading, so its depth/normal pass and the AO itself run
    // at half resolution: a quarter of the pixels for a difference you cannot see at this scale.
    prePass = pass(scene, camera, { samples: 0 })
    prePass.setResolutionScale(0.5)
    prePass.setMRT(mrt({ output: normalView }))
    aoPass = ao(prePass.getTextureNode('depth'), prePass.getTextureNode(), camera)
    aoPass.resolutionScale = 0.5
    scenePass.contextNode = builtinAOContext(aoPass.getTextureNode().sample(screenUV).r)
  }
  scenePass.setMRT(mrt({ output, emissive }))
  const color = scenePass.getTextureNode('output')
  const glow = bloom(scenePass.getTextureNode('emissive'), 0.24, 0.45, 0)
  // Keep the scene's coverage; bloom's alpha would obscure the HTML backdrop.
  pipeline.outputNode = vec4(color.rgb.add(glow.rgb), color.a)
  return {
    render: () => pipeline.render(),
    dispose() {
      pipeline.dispose()
      glow.dispose()
      aoPass?.dispose()
      prePass?.dispose()
      scenePass.dispose()
    },
  }
}
