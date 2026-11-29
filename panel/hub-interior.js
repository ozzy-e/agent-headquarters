import * as THREE from 'three/webgpu'
import { buildHubProgram } from './hub-programs.js'
import { createHubNavigation } from './hub-navigation.js'
import { buildCommons } from './hub-commons.js'

// Room envelope is shared; each alternate workplace owns its desk plan, fit-out and navigation.
// Entry and seating are at the same floor elevation in every hub.
const DESKTOP = 0.75
const QUARTER_TURN = Math.PI / 2
const CHAIR_RADIUS = 0.3 // half the footprint of a task chair, for walking routes
const DARK = 0x20262c
const WHITE = 0xe1e5e3
const TEAL = 0x317c78
const AMBER = 0xdfa13e
const PLANT = 0x487246
const LEAF = 0x6f9254

const HUBS = {
  'bay-area': { title: 'PROTOTYPE LAB', subtitle: 'RAPID FABRICATION / BAY 01', wall: 0xd7e1d7, floor: 0xaaaead, casework: 0xc8d3c7, worktop: 0xdcc9a1, accent: 0x267e72, mark: 0xe3cb59, base: 0x717e7a, finish: 'slab', facade: 'panel', furnish: bayArea },
  seattle: { title: 'CLOUD OPERATIONS', subtitle: 'SERVICE HEALTH / PACIFIC REGION', wall: 0xb8c8d3, floor: 0xaa8b69, casework: 0x4d6678, worktop: 0xc5ac8c, accent: 0x2d6275, mark: 0x71c6cc, base: 0x444e64, finish: 'wood', facade: 'ribbed', furnish: seattle },
  austin: { title: 'HARDWARE SHOP', subtitle: 'BOARD BRING-UP / REWORK', wall: 0xddc9b5, floor: 0xa89985, casework: 0x515659, worktop: 0xcead7e, accent: 0xb75232, mark: 0xe4b053, base: 0x995d47, finish: 'slab', facade: 'brick', furnish: austin },
  boston: { title: 'ROBOTICS LAB', subtitle: 'MECHATRONICS / CALIBRATION', wall: 0xd4d9d8, floor: 0xc2c7c9, casework: 0xc7d3d5, worktop: 0xdfe7e5, accent: 0xba523c, mark: 0xf3a54f, base: 0x7b4740, finish: 'tile', facade: 'brick', furnish: boston },
  dc: { title: 'SECURE BRIEFING', subtitle: 'OPERATIONS / SITUATION ROOM', wall: 0xc4c4b8, floor: 0x7e8892, casework: 0x576779, worktop: 0xa68865, accent: 0x314958, mark: 0xb4a67d, base: 0x7c7772, finish: 'carpet', facade: 'panel', furnish: dc },
  'los-angeles': { title: 'MOTION STAGE', subtitle: 'VOLUME A / PERFORMANCE CAPTURE', wall: 0xb0a9b9, floor: 0x807785, casework: 0x4f485c, worktop: 0xc2afb3, accent: 0x5d477d, mark: 0xba9cde, base: 0x665267, finish: 'slab', facade: 'ribbed', furnish: losAngeles },
  'research-triangle': { title: 'PLANT RESEARCH', subtitle: 'GROWTH TRIALS / COLLABORATION', wall: 0xcddccc, floor: 0xb9a784, casework: 0x9caf8e, worktop: 0xd9c49e, accent: 0x597c51, mark: 0xdbcf7c, base: 0x73796a, finish: 'wood', facade: 'panel', furnish: researchTriangle },
  'denver-boulder': { title: 'FLIGHT WORKSHOP', subtitle: 'AIRFRAME / WIND-TUNNEL MODELS', wall: 0xc6ccca, floor: 0xa5a69c, casework: 0x647775, worktop: 0xc3ac86, accent: 0x4a6c6e, mark: 0xd6874c, base: 0x747d79, finish: 'slab', facade: 'ribbed', furnish: denverBoulder },
  'dallas-fort-worth': { title: 'SYSTEMS LAB', subtitle: 'RACK INTEGRATION / THERMAL TEST', wall: 0xbfcdd2, floor: 0x969fa6, casework: 0x4c6270, worktop: 0xc4d2d5, accent: 0x2e6573, mark: 0x62cacc, base: 0x586f7a, finish: 'tile', facade: 'ribbed', furnish: dallasFortWorth },
  atlanta: { title: 'PAYMENTS STUDIO', subtitle: 'POINT OF SALE / PRODUCT DESIGN', wall: 0xdbcecc, floor: 0x9f8988, casework: 0x654c5f, worktop: 0xd6b996, accent: 0x824b69, mark: 0xd9a86a, base: 0x82565e, finish: 'carpet', facade: 'brick', furnish: atlanta },
  'silicon-slopes': { title: 'PRODUCT WORKSHOP', subtitle: 'SPRINT PLANNING / CUSTOMER SUCCESS', wall: 0xd3dad4, floor: 0xc5b498, casework: 0x789187, worktop: 0xdac49d, accent: 0x3e7571, mark: 0xcf7852, base: 0x767873, finish: 'wood', facade: 'panel', furnish: siliconSlopes },
}

// [executive backdrop, desk, plaque], [meeting table, width, depth, seats per side, board],
// [lounge seating, coffee table]. Keep each hub's furniture inside its existing circulation bay.
const ROOM_DESIGNS = {
  'bay-area': { office: ['pinboard', 'sled', 'FOUNDER LAB'], meeting: ['split', 2.95, 1.14, 2, 'PROTOTYPE REVIEW'], lounge: ['pair', 'low-block'] },
  seattle: { office: ['slats', 'round', 'NORTHWEST HQ'], meeting: ['boat', 3.2, 1.18, 3, 'OPERATIONS SYNC'], lounge: ['sectional', 'oval'] },
  austin: { office: ['pegboard', 'truss', 'SHOP OFFICE'], meeting: ['truss', 3.14, 1.06, 3, 'BUILD REVIEW'], lounge: ['booth', 'workbench'] },
  boston: { office: ['grid', 'pedestal', 'LAB DIRECTOR'], meeting: ['round', 1.90, 1.90, 2, 'CALIBRATION CIRCLE'], lounge: ['chairs', 'round'] },
  dc: { office: ['panels', 'plinth', 'DIRECTORATE'], meeting: ['wing', 3.05, 1.22, 3, 'BRIEFING QUEUE'], lounge: ['pair', 'oval'] },
  'los-angeles': { office: ['acoustic', 'round', 'PRODUCER SUITE'], meeting: ['oval', 3.2, 1.30, 3, 'SCREENING NOTES'], lounge: ['sectional', 'round'] },
  'research-triangle': { office: ['garden', 'sled', 'RESEARCH LEAD'], meeting: ['petal', 2.9, 1.25, 2, 'GROWTH REVIEW'], lounge: ['chairs', 'oval'] },
  'denver-boulder': { office: ['ribs', 'truss', 'FLIGHT DIRECTOR'], meeting: ['runway', 3.34, 0.9, 3, 'FLIGHT READINESS'], lounge: ['booth', 'low-block'] },
  'dallas-fort-worth': { office: ['rack', 'pedestal', 'INTEGRATION LEAD'], meeting: ['console', 3.12, 1.02, 3, 'INTEGRATION SYNC'], lounge: ['pair', 'workbench'] },
  atlanta: { office: ['gallery', 'plinth', 'DESIGN DIRECTOR'], meeting: ['capsule', 2.98, 1.18, 2, 'PRODUCT CRITIQUE'], lounge: ['sectional', 'low-block'] },
  'silicon-slopes': { office: ['workshop', 'sled', 'PRODUCT HQ'], meeting: ['pods', 2.86, 1.24, 2, 'SPRINT PLANNING'], lounge: ['booth', 'oval'] },
}
const LOFT_OFFICE = ['brick', 'plinth', 'THE LOFT OFFICE']

// [number of bays, opening width, sill height, head height], in metres. Keep the
// windows in this plan so the wall openings and city panorama can't drift apart.
const GLAZING = {
  'bay-area': [4, 3.18, 0.20, 3.02],
  seattle: [5, 2.48, 0.22, 3.04],
  austin: [4, 2.62, 1.16, 2.76],
  boston: [7, 1.36, 0.39, 2.89],
  dc: [5, 1.76, 0.70, 2.89],
  'los-angeles': [4, 3.02, 0.12, 2.95],
  'research-triangle': [7, 1.80, 0.11, 3.08],
  'denver-boulder': [3, 4.18, 0.66, 2.94],
  'dallas-fort-worth': [6, 1.64, 1.55, 2.86],
  atlanta: [5, 2.21, 0.48, 2.53],
  'silicon-slopes': [3, 4.15, 0.26, 2.89],
}

function glazing(id, { back, front }) {
  const [count, width, sill, head] = GLAZING[id]
  const spacing = (front - back) / count
  return { centres: Array.from({ length: count }, (_, i) => back + (i + 0.5) * spacing), width, sill, head }
}

// Unit primitives are instanced by shape, finish and shadow behavior. The artwork is
// the only individual surfaces; shared chair meshes keep the glTF kit's geometry but use this
// kit's own copies of its materials (`own`), which the kit disposes.
function createKit(group, hub) {
  const batches = new Map()
  const shapes = new Map()
  const materials = new Map()
  const textures = []
  const liveBoards = []
  const emptyBoardView = { needs: [], working: 0, done: 0, projects: [] }
  let boardSnapshot = JSON.stringify(emptyBoardView)
  const obstacles = []
  const surfaces = new Set()
  const owned = new Map() // shared material -> this kit's copy
  const own = (material) => {
    if (!owned.has(material)) {
      const copy = material.clone()
      owned.set(material, copy)
      surfaces.add(copy)
    }
    return owned.get(material)
  }
  const instances = []
  const position = new THREE.Vector3()
  const rotation = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const direction = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)
  const euler = new THREE.Euler()
  const tint = new THREE.Color()
  const finishes = {
    wall: [hub.wall, 0.9], floor: [hub.floor, 0.88], timber: [hub.worktop, 0.64],
    casework: [hub.casework, 0.73], accent: [hub.accent, 0.83], mark: [hub.mark, 0.72],
    base: [hub.base, 0.89], steel: [0x79888b, 0.37, 0.72],
    dark: [DARK, 0.65], white: [WHITE, 0.54], fabric: [0xffffff, 1],
    matte: [0xffffff, 0.8], enamel: [0xffffff, 0.46, 0.06], LED: [0xffffff, 0.46, 0, 0x546b6d],
  }
  const material = (slot) => {
    if (!materials.has(slot)) {
      const [color, roughness, metalness = 0, emissive = 0] = finishes[slot]
      materials.set(slot, new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive }))
    }
    return materials.get(slot)
  }
  const geometry = (shape) => {
    if (!shapes.has(shape)) {
      const make = {
        box: () => new THREE.BoxGeometry(),
        cyl: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
        pot: () => new THREE.CylinderGeometry(0.5, 0.34, 1, 14),
        shade: () => new THREE.CylinderGeometry(0.21, 0.5, 1, 16),
        ball: () => new THREE.SphereGeometry(0.5, 12, 8),
        plane: () => new THREE.PlaneGeometry(),
        wing: () => {
          const outline = new THREE.Shape()
          outline.moveTo(-0.5, 0.27)
          outline.lineTo(-0.12, -0.41)
          outline.lineTo(0.12, -0.41)
          outline.lineTo(0.5, 0.27)
          outline.lineTo(0.46, 0.38)
          outline.lineTo(0.14, 0.18)
          outline.lineTo(-0.14, 0.18)
          outline.lineTo(-0.46, 0.38)
          outline.closePath()
          return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).rotateX(QUARTER_TURN).translate(0, 0.5, 0)
        },
      }
      shapes.set(shape, make[shape]())
    }
    return shapes.get(shape)
  }
  let reservingExecutiveBay = false
  const inExecutiveBay = (x, z) => reservingExecutiveBay && x >= 4.55 && x <= 7.55 && z <= -4.4

  function queue(shape, slot, color, cast) {
    if (inExecutiveBay(position.x, position.z)) return
    const key = `${shape}:${slot}:${cast}`
    if (!batches.has(key)) batches.set(key, { shape, slot, cast, matrices: [], colors: [] })
    const batch = batches.get(key)
    const matrix = new THREE.Matrix4().compose(position, rotation, scale)
    batch.matrices.push(matrix)
    const m = matrix.elements
    const y = (Math.abs(m[1]) + Math.abs(m[5]) + Math.abs(m[9])) / 2
    if (position.y + y >= 0.24 && position.y - y <= 1.48) {
      const x = (Math.abs(m[0]) + Math.abs(m[4]) + Math.abs(m[8])) / 2
      const z = (Math.abs(m[2]) + Math.abs(m[6]) + Math.abs(m[10])) / 2
      // Small clutter is ignored, but anything a metre or taller is in the way however thin it is
      // (structural posts, frames, floor lamps).
      if (Math.max(x, z) >= 0.1 || y >= 0.5) obstacles.push([position.x - x, position.z - z, position.x + x, position.z + z])
    }
    batch.colors.push(color)
  }
  function part(shape, slot, x, y, z, w, h, d, yaw = 0, color, cast = true, rx = 0, rz = 0) {
    position.set(x, y + h / 2, z)
    scale.set(w, h, d)
    rotation.setFromEuler(euler.set(rx, yaw, rz))
    queue(shape, slot, color, cast)
  }
  const box = (...args) => part('box', ...args)
  const cyl = (slot, x, y, z, d, h, color) => part('cyl', slot, x, y, z, d, h, d, 0, color)
  function rod(slot, x0, y0, z0, x1, y1, z1, diameter, color) {
    direction.set(x1 - x0, y1 - y0, z1 - z0)
    const length = direction.length()
    position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    scale.set(diameter, length, diameter)
    rotation.setFromUnitVectors(up, direction.divideScalar(length))
    queue('cyl', slot, color, true)
  }
  function surface(mat, x, y, z, w, h, yaw) {
    const mesh = new THREE.Mesh(geometry('plane'), mat)
    mesh.position.set(x, y, z)
    mesh.rotation.y = yaw
    mesh.scale.set(w, h, 1)
    mesh.receiveShadow = true
    mesh.updateMatrix()
    mesh.matrixAutoUpdate = false
    group.add(mesh)
    surfaces.add(mat)
  }
  function board(x, y, z, w, h, { yaw = 0, kind = 'cards', title = hub.title, subtitle = hub.subtitle, screen = false, live = null } = {}) {
    if (inExecutiveBay(x, z)) return
    const map = graphic(hub, kind, title, subtitle, screen)
    map.anisotropy = 8 // wall graphics are seen at a grazing angle; the renderer clamps to the device
    textures.push(map)
    if (live) {
      const item = { map, live, title, subtitle, screen }
      liveBoards.push(item)
      paintLiveBoard(hub, item, emptyBoardView)
    }
    box(screen ? 'dark' : 'timber', x, y - (h + 0.07) / 2, z, w + 0.07, h + 0.07, 0.038, yaw)
    surface(new THREE.MeshStandardMaterial({ map, roughness: screen ? 0.4 : 0.78, emissive: screen ? 0x303b40 : 0, emissiveMap: screen ? map : null }), x + Math.sin(yaw) * 0.023, y, z + Math.cos(yaw) * 0.023, w, h, yaw)
  }
  function setBoardView(view) {
    // Copy into a stable shape so equivalent data never causes another canvas upload.
    const next = {
      needs: view.needs.map(({ label, workspace }) => ({ label, workspace })),
      working: view.working,
      done: view.done,
      projects: view.projects.map(({ name, count }) => ({ name, count })),
    }
    const snapshot = JSON.stringify(next)
    if (snapshot === boardSnapshot) return
    boardSnapshot = snapshot
    for (const item of liveBoards) {
      paintLiveBoard(hub, item, next)
      item.map.needsUpdate = true
    }
  }
  return {
    hub, box, cyl, part, rod, board, own, obstacles, setBoardView,
    furnishAroundExecutiveBay(build) {
      reservingExecutiveBay = true
      try { return build() } finally { reservingExecutiveBay = false }
    },
    finish() {
      for (const { shape, slot, cast, matrices, colors } of batches.values()) {
        const mesh = new THREE.InstancedMesh(geometry(shape), material(slot), matrices.length)
        mesh.name = `${shape}/${slot}`
        mesh.castShadow = cast
        mesh.receiveShadow = true
        mesh.matrixAutoUpdate = false
        for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i])
        if (colors.some((color) => color !== undefined)) {
          for (let i = 0; i < colors.length; i++) mesh.setColorAt(i, tint.setHex(colors[i] ?? 0xffffff))
        }
        instances.push(mesh)
        group.add(mesh)
      }
      batches.clear()
    },
    dispose() {
      group.removeFromParent()
      group.clear()
      for (const mesh of instances) mesh.dispose()
      for (const shape of shapes.values()) shape.dispose()
      for (const mat of materials.values()) mat.dispose()
      for (const mat of surfaces) mat.dispose()
      for (const texture of textures) texture.dispose()
    },
  }
}

// A locally painted, correctly color-managed desktop or wall display. The graphics carry the
// physical zone's identity (scope trace, service topology, capture targets, kanban, etc.).
function graphic(hub, kind, title, subtitle, screen) {
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 360
  const g = canvas.getContext('2d')
  const hex = (color) => `#${color.toString(16).padStart(6, '0')}`
  const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h) }
  const line = (color, width, points) => {
    g.strokeStyle = color
    g.lineWidth = width
    g.beginPath()
    g.moveTo(...points[0])
    for (let i = 1; i < points.length; i++) g.lineTo(...points[i])
    g.stroke()
  }
  const ink = screen ? '#dceeea' : '#233338'
  const accent = hex(hub.accent)
  const mark = hex(hub.mark)
  fill(screen ? '#151f2c' : '#e6e6db', 0, 0, 768, 360)
  fill(accent, 0, 0, 768, 16)
  fill(mark, 28, 39, 11, 76)
  g.fillStyle = ink
  g.font = 'bold 58px sans-serif'
  g.fillText(title, 58, 84, 674)
  g.font = 'bold 19px monospace'
  g.fillText(subtitle, 60, 116, 670)
  fill(accent, 29, 145, 710, 2)
  if (kind === 'network' || kind === 'capture' || kind === 'scope' || kind === 'airfoil') {
    g.globalAlpha = 0.34
    for (let x = 32; x < 740; x += 32) fill(accent, x, 166, 1, 172)
    for (let y = 173; y < 340; y += 27) fill(accent, 29, y, 711, 1)
    g.globalAlpha = 1
    if (kind === 'network') {
      for (const [i, y] of [209, 254, 299].entries()) {
        line(mark, 4, [[162, 254], [290, 254], [345, y], [543, y], [600, 254]])
        fill(i === 1 ? mark : accent, 355, y - 9, 62, 18)
        fill(i === 1 ? mark : accent, 490, y - 9, 64, 18)
      }
      fill(mark, 108, 231, 60, 46)
      fill(mark, 596, 231, 60, 46)
    } else if (kind === 'capture') {
      for (const [i, x] of [148, 305, 465, 622].entries()) {
        const y = i % 2 ? 218 : 262
        g.strokeStyle = mark
        g.lineWidth = 4
        g.beginPath()
        g.arc(x, y, 29, 0, Math.PI * 2)
        g.stroke()
        line(ink, 3, [[x - 42, y], [x + 42, y]])
        line(ink, 3, [[x, y - 42], [x, y + 42]])
      }
    } else if (kind === 'airfoil') {
      line(mark, 6, [[110, 279], [150, 252], [207, 230], [280, 217], [365, 216], [474, 225], [581, 245], [664, 263], [595, 267], [431, 261], [346, 259], [244, 273], [166, 291], [110, 279]])
      line(ink, 2, [[97, 264], [682, 264]])
    } else {
      line(mark, 6, [[38, 281], [145, 281], [145, 221], [221, 221], [221, 281], [314, 281], [314, 197], [371, 197], [371, 281], [445, 281], [445, 232], [541, 232], [541, 281], [730, 281]])
    }
  } else {
    const columns = kind === 'charts' ? 5 : 3
    for (let i = 0; i < columns; i++) {
      const w = 680 / columns - 12
      const x = 40 + i * (w + 12)
      if (kind === 'charts') {
        const h = [55, 93, 73, 130, 151][i]
        fill(i % 2 ? accent : mark, x, 326 - h, w, h)
      } else {
        fill(accent, x, 173, w, 15)
        for (let j = 0; j < 3; j++) {
          fill((i + j) % 3 ? '#c3cfca' : mark, x, 201 + j * 43, w, 33)
          fill(ink, x + 11, 215 + j * 43, w * (0.3 + ((i + j) % 3) * 0.14), 4)
        }
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

// Live boards retain the room's name and colors; only the information below the masthead changes.
function paintLiveBoard(hub, { map, live, title, subtitle, screen }, view) {
  const g = map.image.getContext('2d')
  const hex = (color) => `#${color.toString(16).padStart(6, '0')}`
  const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h) }
  const ink = screen ? '#dceeea' : '#233338'
  const muted = screen ? '#a7bfbd' : '#53635f'
  const panel = screen ? '#22323d' : '#d3dbd3'
  const accent = hex(hub.accent)
  const mark = hex(hub.mark)
  fill(screen ? '#151f2c' : '#e6e6db', 0, 0, 768, 360)
  fill(accent, 0, 0, 768, 16)
  fill(mark, 28, 39, 11, 76)
  g.fillStyle = ink
  g.font = 'bold 58px sans-serif'
  g.fillText(title, 58, 84, 674)
  g.font = 'bold 19px monospace'
  g.fillText(subtitle, 60, 116, 670)
  fill(accent, 29, 145, 710, 2)

  if (live === 'queue') {
    g.font = 'bold 19px monospace'
    g.fillText('NEEDS YOU', 29, 176)
    g.textAlign = 'right'
    g.fillStyle = muted
    g.fillText(`${view.needs.length} WAITING`, 739, 176)
    g.textAlign = 'left'
    if (!view.needs.length) {
      fill(mark, 29, 201, 8, 83)
      g.fillStyle = ink
      g.font = 'bold 34px sans-serif'
      g.fillText('ALL CLEAR', 55, 240)
      g.fillStyle = muted
      g.font = 'bold 17px monospace'
      g.fillText('NO ONE IS WAITING ON YOU', 55, 273)
    }
    for (const [i, need] of view.needs.slice(0, 3).entries()) {
      const y = 191 + i * 47
      fill(panel, 29, y, 710, 39)
      fill(i === 0 ? mark : accent, 29, y, 7, 39)
      g.fillStyle = ink
      g.font = 'bold 22px sans-serif'
      g.fillText(need.label, 50, y + 26, 440)
      g.textAlign = 'right'
      g.fillStyle = muted
      g.font = 'bold 15px monospace'
      g.fillText(need.workspace, 724, y + 25, 235)
      g.textAlign = 'left'
    }
    if (view.needs.length > 3) {
      g.fillStyle = muted
      g.font = 'bold 14px monospace'
      g.fillText(`+${view.needs.length - 3} MORE IN THE QUEUE`, 29, 348)
    }
    return
  }

  for (const [i, [label, value, color]] of [['WORKING', view.working, accent], ['DONE', view.done, mark]].entries()) {
    const x = 29 + i * 365
    fill(panel, x, 162, 345, 78)
    fill(color, x, 162, 7, 78)
    g.fillStyle = muted
    g.font = 'bold 16px monospace'
    g.fillText(label, x + 20, 187)
    g.fillStyle = ink
    g.font = 'bold 40px sans-serif'
    g.fillText(String(value), x + 20, 228)
  }
  g.fillStyle = ink
  g.font = 'bold 16px monospace'
  g.fillText(`PROJECTS · ${view.projects.length}`, 29, 267)
  if (!view.projects.length) {
    g.fillStyle = muted
    g.font = 'bold 19px monospace'
    g.fillText('NO PROJECT ACTIVITY', 29, 310)
    return
  }
  for (const [i, project] of view.projects.slice(0, 4).entries()) {
    const x = 29 + (i % 2) * 365
    const y = 295 + Math.floor(i / 2) * 34
    fill(i % 2 ? mark : accent, x, y - 15, 6, 22)
    g.fillStyle = ink
    g.font = 'bold 17px sans-serif'
    g.fillText(project.name, x + 17, y, 270)
    g.textAlign = 'right'
    g.font = 'bold 18px monospace'
    g.fillText(String(project.count), x + 340, y)
    g.textAlign = 'left'
  }
}

function shell(k, { room, windows }) {
  const { left, right, back, front, height } = room
  const { centres, width, sill, head } = windows
  const { box, hub } = k
  const span = right - left
  const depth = front - back
  const x = (left + right) / 2
  const z = (back + front) / 2
  const t = 0.2
  const still = (slot, px, y, pz, w, h, d, color) => box(slot, px, y, pz, w, h, d, 0, color, false)

  still('floor', x, -0.20, z, span + t * 2, 0.186, depth + t * 2)
  // Finish courses share one primitive and material. A staggered joint and subdued tonal changes
  // describe actual planks, carpet tiles or concrete pours over the structural slab.
  const [course, repeat, joint] = {
    wood: [0.23, 1.9, 0.009], slab: [2.5, 3.5, 0.012], tile: [0.61, 0.61, 0.012], carpet: [0.91, 0.91, 0.005],
  }[hub.finish]
  const color = new THREE.Color()
  for (let ix = 0; left + ix * course < right - 0.001; ix++) {
    const x0 = left + ix * course
    const w = Math.min(course, right - x0)
    for (let iz = 0, z0 = back; z0 < front - 0.001; iz++) {
      const d = Math.min(front - z0, iz === 0 && ix % 2 && hub.finish === 'wood' ? repeat * 0.5 : repeat)
      if (w > joint && d > joint) {
        const tone = ((ix * 53 + iz * 31 + ix * iz * 17) % 13) - 6
        color.setHex(hub.floor).multiplyScalar(1 + tone * (hub.finish === 'slab' ? 0.009 : 0.018))
        still('matte', x0 + w / 2, -0.014, z0 + d / 2, w - joint, 0.014, d - joint, color.getHex())
      }
      z0 += d
    }
  }

  // These faces receive shadows but do not cast: the live sun represents both the open ceiling
  // and window light, not an exterior sun that should leave the whole cutaway in shadow.
  still('wall', x, 0, back - t / 2, span + t * 2, height, t)
  still('casework', x, 0.014, back + 0.019, span, 0.115, 0.038)
  still('wall', right + t / 2, 0, z, t, sill, depth)
  still('wall', right + t / 2, head, z, t, height - head, depth)
  const pier = (a, b) => still('wall', right + t / 2, sill, (a + b) / 2, t, head - sill, b - a)
  const frame = hub.facade === 'panel' ? 'steel' : 'dark'
  let end = back
  for (const centre of centres) {
    const start = centre - width / 2
    pier(end, start)
    end = centre + width / 2
    still('casework', right + 0.004, sill - 0.045, centre, 0.29, 0.045, width + 0.08)
    for (const p of [start + 0.024, end - 0.024]) still(frame, right + 0.099, sill, p, 0.084, head - sill, 0.048)
    for (const y of [sill, head - 0.052]) still(frame, right + 0.099, y, centre, 0.084, 0.052, width - 0.096)
    if (hub.facade !== 'panel') still(frame, right + 0.099, sill + 0.68, centre, 0.054, 0.041, width - 0.096)
    if (hub.facade === 'brick') still(frame, right + 0.099, sill, centre, 0.054, head - sill, 0.034)
  }
  pier(end, front)
  still('casework', right - 0.02, 0.014, z, 0.04, 0.115, depth)
}

function facadeStorey({ box, hub }, { left, right, back, front, facadeBottom }) {
  const span = right - left
  const depth = front - back
  const x = (left + right) / 2
  const z = (back + front) / 2

  // Repeatable lower storey under the two cut edges.
  const ground = -facadeBottom
  const body = (slot, px, y, pz, w, h, d, color) => box(slot, px, y, pz, w, h, d, 0, color, false)
  body('base', x - 0.12, facadeBottom, front + 0.23, span + 0.64, ground, 0.42)
  body('base', left - 0.25, facadeBottom, z - 0.13, 0.42, ground, depth + 0.26)
  body('wall', x - 0.12, -0.35, front + 0.24, span + 0.7, 0.25, 0.46)
  body('wall', left - 0.25, -0.35, z - 0.1, 0.46, 0.25, depth + 0.35)
  const wide = hub.facade === 'panel'
  const tall = hub.facade === 'ribbed'
  const bayWidth = wide ? 2.47 : tall ? 0.92 : 1.31
  const bayHeight = wide ? 2.14 : tall ? 2.62 : 2.22
  const bayY = facadeBottom + (tall ? 0.54 : 0.7)
  const bay = (px, pz, streetFace) => {
    const pane = (slot, y, w, h, d, shift = 0) => streetFace
      ? body(slot, px + shift, y, pz, w, h, d)
      : body(slot, px, y, pz + shift, d, h, w)
    pane('dark', bayY, bayWidth, bayHeight, 0.025)
    if (wide) {
      for (const offset of [-bayWidth / 6, bayWidth / 6]) pane('steel', bayY, 0.043, bayHeight, 0.045, offset)
    } else {
      pane('steel', bayY + bayHeight * 0.45, bayWidth + 0.015, 0.043, 0.052)
    }
    if (!tall) pane('wall', bayY - 0.079, bayWidth + 0.12, 0.085, 0.15)
  }
  const frontBays = wide ? 6 : tall ? 11 : 8
  const sideBays = wide ? 4 : tall ? 8 : 5
  for (let i = 0; i < frontBays; i++) bay(left + span * (i + 0.5) / frontBays, front + 0.45, true)
  for (let i = 0; i < sideBays; i++) bay(left - 0.47, back + depth * (i + 0.5) / sideBays, false)
  if (hub.facade === 'ribbed') {
    for (let i = 0; i <= frontBays; i++) body('casework', left + span * i / frontBays, facadeBottom, front + 0.454, 0.09, ground - 0.35, 0.065)
    for (let i = 0; i <= sideBays; i++) body('casework', left - 0.474, facadeBottom, back + depth * i / sideBays, 0.065, ground - 0.35, 0.09)
  } else if (hub.facade === 'brick') {
    for (let y = facadeBottom + 0.24; y < -0.35; y += 0.25) {
      body('matte', x - 0.12, y, front + 0.441, span + 0.64, 0.013, 0.012, 0x99827b)
      body('matte', left - 0.461, y, z - 0.13, 0.012, 0.013, depth + 0.26, 0x99827b)
    }
  }
}

function desks(k, { screens, lamp }, poses) {
  const finish = k.hub.finish
  const top = finish === 'tile' ? 'white' : finish === 'carpet' ? 'casework' : 'timber'
  for (const [i, { x, z, yaw }] of poses.entries()) {
    const c = Math.cos(yaw)
    const s = Math.sin(yaw)
    function box(slot, dx, y, dz, w, h, d, angle = 0, color) {
      k.box(slot, x + dx * c + dz * s, y, z - dx * s + dz * c, w, h, d, yaw + angle, color)
    }
    box(top, 0, DESKTOP - 0.045, 0, 0.88, 0.045, 1.43)
    box('dark', 0.25, 0.60, 0, 0.11, 0.10, 1.32)
    for (const end of [-0.65, 0.65]) {
      if (finish === 'wood') {
        box('casework', 0.01, 0, end, 0.75, 0.705, 0.056)
      } else {
        box('steel', 0, 0, end, 0.76, 0.038, 0.050)
        box('casework', 0, 0.65, end, 0.76, 0.055, 0.052)
        for (const side of [-0.32, 0.32]) box('casework', side, 0.035, end, 0.043, 0.62, 0.052)
      }
    }
    for (const screen of screens) {
      box('dark', 0.24, DESKTOP, screen.z, 0.20, 0.014, 0.22)
      box('dark', 0.27, DESKTOP, screen.z, 0.032, 0.30, 0.051)
      box('dark', screen.x + 0.012, screen.y - screen.h / 2 - 0.01, screen.z, 0.022, screen.h + 0.02, screen.w + 0.016)
    }
    box('dark', -0.15, DESKTOP, 0, 0.13, 0.014, 0.42)
    for (let n = -2; n <= 2; n++) box('matte', -0.15, DESKTOP + 0.014, n * 0.064, 0.097, 0.002, 0.054, 0, 0x515961)
    box('dark', -0.15, DESKTOP, -0.33, 0.09, 0.026, 0.056)
    box('dark', lamp.x + 0.10, DESKTOP, lamp.z, 0.12, 0.018, 0.11)
    box('dark', lamp.x + 0.10, DESKTOP + 0.01, lamp.z, 0.021, lamp.y - DESKTOP + 0.083, 0.023)
    box('dark', lamp.x + 0.05, lamp.y + 0.075, lamp.z, 0.13, 0.023, 0.026)
    k.part('shade', 'dark', x + lamp.x * c + lamp.z * s, lamp.y, z - lamp.x * s + lamp.z * c, 0.12, 0.08, 0.12)
    if (i % 2 === 0) box('accent', -0.26, DESKTOP, 0.47, 0.17, 0.03, 0.21, 0.17)
  }
}

function book({ box }, x, y, z, w, d, yaw = 0, cover = 'accent') {
  box(cover, x, y, z, w, 0.021, d, yaw)
  box('white', x, y + 0.004, z, w - 0.014, 0.012, d + 0.002, yaw)
}

function mug({ cyl, box }, x, y, z, color = WHITE) {
  cyl('enamel', x, y, z, 0.081, 0.091, color)
  cyl('matte', x, y + 0.087, z, 0.063, 0.005, 0x644a37)
  for (const h of [0.032, 0.063]) box('enamel', x + 0.043, y + h, z, 0.032, 0.013, 0.012, 0, color)
  box('enamel', x + 0.057, y + 0.034, z, 0.01, 0.037, 0.011, 0, color)
}

function plant({ part, cyl, rod }, x, y, z, size, color = WHITE) {
  part('pot', 'enamel', x, y, z, 0.38 * size, 0.33 * size, 0.38 * size, 0, color)
  cyl('matte', x, y + 0.321 * size, z, 0.342 * size, 0.012 * size, 0x594e3b)
  for (let i = 0; i < 5; i++) {
    const yaw = i * 2.4
    const dx = Math.sin(yaw) * size
    const dz = Math.cos(yaw) * size
    const h = y + (0.68 + (i % 3) * 0.10) * size
    rod('matte', x, y + 0.33 * size, z, x + dx * 0.15, h, z + dz * 0.15, 0.017 * size, PLANT)
    part('ball', 'matte', x + dx * 0.22, h - 0.08 * size, z + dz * 0.22, 0.25 * size, 0.085 * size, 0.43 * size, yaw, i % 2 ? PLANT : LEAF, true, 0.54)
  }
}

function bench({ box }, x, z, w, d, h = 0.91, top = 'timber', frame = 'casework') {
  box(top, x, h - 0.055, z, w, 0.055, d)
  box(frame, x, h - 0.127, z - d / 2 + 0.10, w - 0.08, 0.078, 0.055)
  for (const side of [-1, 1]) {
    const px = x + side * (w / 2 - 0.097)
    box(frame, px, 0.16, z, 0.055, 0.055, d - 0.11)
    for (const pz of [-1, 1]) box(frame, px, 0, z + pz * (d / 2 - 0.092), 0.06, h - 0.04, 0.06)
  }
}

function cabinets({ box }, x, z, w, d, h = 0.91, slots = 3, top = 'timber') {
  box('dark', x, 0, z, w - 0.06, 0.075, d - 0.08)
  box('casework', x, 0.074, z, w - 0.04, h - 0.118, d - 0.045)
  box(top, x, h - 0.049, z, w, 0.049, d + 0.02)
  const step = w / slots
  for (let i = 0; i < slots; i++) {
    const px = x - w / 2 + step * (i + 0.5)
    box('accent', px, 0.102, z + d / 2 - 0.013, step - 0.022, h - 0.17, 0.031)
    box('steel', px, h - 0.22, z + d / 2 + 0.018, step * 0.42, 0.022, 0.04)
  }
}

function shelf({ box }, x, z, w, d, h, levels) {
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) box('steel', x + dx * (w / 2 - 0.025), 0, z + dz * (d / 2 - 0.025), 0.049, h, 0.049)
  for (const y of levels) box('timber', x, y - 0.035, z, w, 0.035, d)
}

function sofa({ box }, x, z, w, yaw, cloth) {
  const s = Math.sin(yaw)
  const c = Math.cos(yaw)
  function part(slot, px, y, pz, a, b, d, color) {
    box(slot, x + px * c + pz * s, y, z - px * s + pz * c, a, b, d, yaw, color)
  }
  part('dark', 0, 0.075, 0, w - 0.08, 0.29, 0.72)
  part('fabric', 0, 0.39, -0.33, w, 0.48, 0.17, cloth)
  for (const sign of [-1, 1]) {
    part('fabric', sign * (w / 2 - 0.079), 0.34, 0, 0.151, 0.28, 0.79, cloth)
    part('fabric', sign * (w - 0.31) / 4, 0.36, 0.065, (w - 0.34) / 2, 0.105, 0.58, cloth)
    for (const zz of [-0.27, 0.27]) part('steel', sign * (w / 2 - 0.16), 0, zz, 0.046, 0.10, 0.048)
  }
}

function mat({ box }, x, z, w, d, color, yaw = 0) {
  box('fabric', x, 0.003, z, w, 0.013, d, yaw, color, false)
}

function table({ cyl }, x, z, size, h = 0.67) {
  cyl('steel', x, 0, z, size * 0.64, 0.042)
  cyl('steel', x, 0.04, z, 0.067, h - 0.04)
  cyl('timber', x, h - 0.038, z, size, 0.038)
}

function divider(k, x, z, d, h, style) {
  const { box } = k
  for (const dz of [-d / 2, d / 2]) box('dark', x, 0, z + dz, 0.11, h, 0.08)
  if (style === 'slats') {
    for (const y of [0.089, h - 0.065]) box('steel', x, y, z, 0.10, 0.035, d)
    for (let i = 0; i < Math.ceil(d / 0.175); i++) box('timber', x, 0.11, z - d / 2 + 0.09 + i * 0.165, 0.13, h - 0.15, 0.058)
  } else {
    box('accent', x, 0.084, z, 0.115, h - 0.14, d)
    for (let i = 1; i < Math.ceil(d / 0.42); i++) box('casework', x, 0.092, z - d / 2 + i * 0.42, 0.12, h - 0.15, 0.021)
  }
}

function meeting(k, layout, chair, [shape, w, d, perSide, title]) {
  const { box, board, part } = k
  const { x, z } = layout.fishbowl.table
  mat(k, x, z, shape === 'round' ? 3.3 : w + 0.50, 3.02, k.hub.casework)
  const top = (slot, px, pz, width, depth, yaw = 0, lift = 0) =>
    box(slot, px, DESKTOP - 0.06 + lift, pz, width, 0.06, depth, yaw)
  const round = (slot, px, width, depth, lift = 0) =>
    part('cyl', slot, px, DESKTOP - 0.06 + lift, z, width, 0.06, depth)
  if (shape === 'round' || shape === 'oval') {
    round('timber', x, w, d)
  } else if (shape === 'split' || shape === 'pods' || shape === 'petal') {
    for (const dx of [-w / 4, w / 4]) {
      if (shape === 'split') top('white', x + dx, z, w / 2 - 0.10, d)
      else round('timber', x + dx, w / 2 + (shape === 'petal' ? 0.24 : -0.04), d, shape === 'petal' && dx > 0 ? 0.004 : 0)
    }
  } else if (shape === 'capsule' || shape === 'runway') {
    top('timber', x, z, w - d, d)
    for (const dx of [-(w - d) / 2, (w - d) / 2]) round('timber', x + dx, d, d, 0.004)
    if (shape === 'runway') box('mark', x, DESKTOP + 0.004, z, w - 0.32, 0.006, 0.075)
  } else if (shape === 'boat' || shape === 'wing') {
    top('timber', x, z, w - 0.47, d - 0.10)
    for (const side of [-1, 1]) {
      top('timber', x + side * (w / 2 - 0.42), z - (shape === 'wing' ? 0.15 : 0), 0.83, d * 0.73, side * 0.18, 0.004)
    }
  } else {
    top('timber', x, z, w, d)
    if (shape === 'console') box('steel', x, DESKTOP, z, w - 0.27, 0.033, 0.17)
  }
  for (const dx of shape === 'round' ? [0] : [-w * 0.28, w * 0.28]) {
    if (shape === 'truss' || shape === 'runway') {
      for (const side of [-1, 1]) {
        k.rod('steel', x + dx, 0.67, z + side * 0.12, x + dx, 0.05, z + side * 0.36, 0.055)
      }
    } else {
      box(shape === 'console' ? 'casework' : 'dark', x + dx, 0, z, shape === 'round' ? 0.38 : 0.20, DESKTOP - 0.06, d * 0.56)
    }
  }
  const addSeat = (x, z, yaw) => {
    // Shares the office chair's geometry but takes this kit's copies of its materials: disposing
    // those with the interior is what frees the renderer's per-object state for these chairs.
    const seat = chair.clone(true)
    seat.traverse((o) => {
      if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(k.own) : k.own(o.material)
    })
    seat.position.set(x, 0, z)
    seat.rotation.y = yaw
    seat.updateMatrix()
    seat.matrixAutoUpdate = false
    k.obstacles.push([x - CHAIR_RADIUS, z - CHAIR_RADIUS, x + CHAIR_RADIUS, z + CHAIR_RADIUS])
    return seat
  }
  const chairs = []
  if (shape === 'round') {
    const r = w / 2 + 0.39
    for (let i = 0; i < 4; i++) {
      const yaw = (i + 0.5) * QUARTER_TURN
      chairs.push(addSeat(x - Math.sin(yaw) * r, z - Math.cos(yaw) * r, yaw))
    }
  } else {
    for (let i = 0; i < perSide; i++) {
      const dx = ((i + 0.5) / perSide - 0.5) * (w - 0.23)
      chairs.push(addSeat(x + dx, z + d / 2 + 0.39, Math.PI))
      chairs.push(addSeat(x + dx, z - d / 2 - 0.39, 0))
    }
  }
  const screen = shape === 'wing' || shape === 'oval' || shape === 'console'
  board(x, 1.86, -7.95, 2.34, 1.04, { title, subtitle: k.hub.subtitle, screen, kind: screen ? 'network' : 'cards', live: 'queue' })
  book(k, x - w * 0.17, DESKTOP, z + d * 0.24, 0.24, 0.17, -0.12)
  mug(k, x + w * 0.19, DESKTOP, z + d * 0.22, k.hub.mark)
  return chairs
}


// Specialist furniture is assembled from the same construction kit, but each suite has an
// authored footprint and one or two objects that only belong in that team's workplace.
function espresso(k, x, y, z) {
  const { box, cyl } = k
  box('dark', x, y, z, 0.73, 0.08, 0.43)
  box('steel', x, y + 0.071, z - 0.104, 0.68, 0.36, 0.24)
  box('steel', x, y + 0.31, z + 0.025, 0.71, 0.12, 0.16)
  box('dark', x, y + 0.348, z + 0.116, 0.26, 0.058, 0.026)
  for (const dx of [-0.165, 0.165]) {
    cyl('steel', x + dx, y + 0.232, z + 0.112, 0.053, 0.085)
    mug(k, x + dx, y + 0.08, z + 0.112, k.hub.mark)
  }
  cyl('dark', x + 0.56, y, z - 0.007, 0.19, 0.23)
  cyl('enamel', x + 0.56, y + 0.23, z - 0.007, 0.14, 0.14, 0xa99785)
}

function printer({ box, rod }, x, y, z, color) {
  const w = 0.63
  box('dark', x, y, z, w, 0.098, 0.56)
  for (const dx of [-0.285, 0.285]) for (const dz of [-0.247, 0.247]) box('dark', x + dx, y + 0.075, z + dz, 0.044, 0.57, 0.041)
  box('accent', x, y + 0.60, z, w, 0.055, 0.55)
  box('steel', x, y + 0.44, z, 0.605, 0.034, 0.035)
  box('white', x, y + 0.13, z + 0.035, 0.43, 0.024, 0.39)
  box('enamel', x, y + 0.15, z + 0.058, 0.215, 0.19, 0.22, 0, color)
  box('dark', x, y + 0.395, z + 0.017, 0.083, 0.106, 0.091)
  rod('steel', x, y + 0.40, z + 0.024, x, y + 0.339, z + 0.024, 0.015)
}

function instrument({ box, cyl }, x, y, z, w = 0.56) {
  box('dark', x, y, z, w, 0.30, 0.29)
  box('steel', x, y + 0.029, z + 0.148, w - 0.04, 0.24, 0.024)
  box('LED', x - w * 0.15, y + 0.091, z + 0.163, w * 0.48, 0.136, 0.012, 0, 0x203f49)
  for (const [i, h] of [0.052, 0.087, 0.077, 0.108].entries()) box('LED', x - w * (0.323 - i * 0.103), y + 0.102, z + 0.17, w * 0.067, h, 0.005, 0, 0x70cac0)
  for (const dx of [0.11, 0.18]) cyl('dark', x + dx, y + 0.11, z + 0.185, 0.035, 0.048)
}

function toolbox({ box }, x, y, z, w, color, d = 0.43) {
  box('matte', x, y, z, w, 0.26, d, 0, color)
  box('dark', x, y + 0.178, z, w + 0.018, 0.026, d + 0.018)
  for (const dx of [-w * 0.31, w * 0.31]) box('steel', x + dx, y + 0.16, z + d / 2 + 0.01, 0.037, 0.084, 0.025)
  box('dark', x, y + 0.253, z, w * 0.37, 0.033, 0.053)
}

function pcb({ box }, x, y, z, yaw = 0) {
  box('matte', x, y, z, 0.32, 0.019, 0.22, yaw, 0x367064)
  box('dark', x, y + 0.019, z, 0.113, 0.026, 0.104, yaw)
  for (const dz of [-0.077, 0.077]) {
    box('enamel', x - dz * Math.sin(yaw), y + 0.019, z + dz * Math.cos(yaw), 0.23, 0.012, 0.028, yaw, 0xc6ab62)
  }
}

function backDisplay(k, kind, screen = false) {
  k.board(6.02, 1.97, -7.945, 2.65, 1.23, { kind, screen })
}

function testBay(k, x, z, w, d, color) {
  mat(k, x, z, w, d, color)
  const { box } = k
  for (const side of [-1, 1]) {
    box('mark', x + side * (w / 2 - 0.055), 0.016, z, 0.045, 0.005, d - 0.08, 0, undefined, false)
    for (const end of [-1, 1]) box('mark', x + side * (w / 2 - 0.25), 0.016, z + end * (d / 2 - 0.052), 0.44, 0.005, 0.045, 0, undefined, false)
  }
}

function bayArea(k) {
  const { hub, box, board } = k
  mat(k, 5.95, -1.62, 2.4, 2.85, 0x99bcb0)
  bench(k, 5.96, -1.52, 2.07, 0.84)
  for (const [i, x] of [5.51, 6.41].entries()) printer(k, x, 0.91, -1.49, i ? hub.mark : 0xcc774f)
  divider(k, 7.04, -1.62, 2.58, 1.86, 'solid')
  board(6.95, 1.43, -1.48, 1.62, 0.72, { yaw: -QUARTER_TURN, kind: 'scope' })

  testBay(k, 6.02, -5.86, 2.47, 1.42, 0x708f87)
  bench(k, 6.03, -6.03, 1.95, 0.88, 0.885, 'white')
  box('dark', 6.0, 0.885, -6.0, 0.85, 0.093, 0.43)
  for (const x of [5.7, 6.30]) box('mark', x, 0.975, -6.0, 0.11, 0.16, 0.38)
  pcb(k, 6.02, 0.985, -6.0)
  toolbox(k, 6.72, 0.885, -6.08, 0.43, hub.accent)
  backDisplay(k, 'scope', true)

  bench(k, 6.16, 1.9, 1.53, 0.68, 0.87)
  for (const [i, x] of [5.69, 6.06, 6.45].entries()) pcb(k, x, 0.87, 1.94, (i - 1) * 0.14)
  cabinets(k, 8.97, -5.28, 1.29, 0.67, 1.08)
  toolbox(k, 8.94, 1.08, -5.32, 0.69, 0xdfbc51)
}

function statusConsole(k, x, z, w, title, subtitle = 'SERVICE TELEMETRY', kind = 'network') {
  bench(k, x, z, w, 0.73, 0.82, 'white', 'dark')
  const { box, board } = k
  for (const dx of [-0.35, 0.35]) box('steel', x + dx, 0.82, z - 0.04, 0.08, 0.26, 0.10)
  board(x, 1.26, z - 0.07, w - 0.22, 0.49, { kind, title, subtitle, screen: true })
  box('dark', x, 0.82, z + 0.22, 0.48, 0.021, 0.151)
}

function seattle(k) {
  const { hub, box, board } = k
  mat(k, 6.01, -5.95, 2.47, 2.91, 0x415b6a)
  statusConsole(k, 6.04, -5.87, 1.98, 'SERVICE HEALTH')
  backDisplay(k, 'network', true)
  divider(k, 7.07, -6.66, 2.00, 1.45, 'solid')
  rack(k, 8.96, -5.57, 0.82, 1.77)
  rack(k, 8.96, -4.57, 0.82, 1.77)
  shelf(k, -6.73, -7.60, 1.86, 0.57, 2.23, [0.90, 1.44, 1.94])
  for (const y of [0.90, 1.44, 1.94]) for (let i = 0; i < 5; i++) mug(k, -7.35 + i * 0.28, y, -7.51, i % 2 ? hub.mark : WHITE)
  board(-3.89, 1.78, -7.91, 1.43, 0.86, { title: 'COFFEE BAR', subtitle: 'ROASTED IN THE NORTHWEST' })

  mat(k, 6.03, -0.99, 2.35, 1.86, 0x637f8c)
}

function toolWall(k, x, z) {
  const { box, rod } = k
  divider(k, x, z, 2.39, 1.92, 'solid')
  box('timber', x - 0.082, 0.99, z, 0.051, 0.85, 1.96)
  for (let i = 0; i < 7; i++) {
    const pz = z - 0.76 + i * 0.246
    rod('steel', x - 0.123, 1.62, pz, x - 0.123, 1.33 + (i % 3) * 0.06, pz, 0.023)
    box('mark', x - 0.126, 1.26 + (i % 3) * 0.06, pz, 0.043, 0.13, 0.045, 0, undefined)
    box('dark', x - 0.116, 1.60, pz, 0.051, 0.054, 0.066)
  }
  box('steel', x - 0.10, 1.77, z, 0.085, 0.045, 1.72)
}

function austin(k) {
  const { hub, box, board } = k
  testBay(k, 5.99, -1.65, 2.43, 2.73, 0xb57a58)
  bench(k, 6.0, -1.55, 1.95, 0.92, 0.93, 'timber', 'accent')
  toolWall(k, 7.01, -1.72)
  for (const x of [5.35, 6.1]) instrument(k, x, 0.93, -1.75)
  pcb(k, 5.80, 0.93, -1.32, -0.16)
  toolbox(k, 6.64, 0.93, -1.63, 0.45, AMBER)
  for (const x of [5.38, 6.07, 6.70]) box('matte', x, 0.935, -1.23, 0.34, 0.013, 0.19, 0, 0xa17655)

  bench(k, -6.74, -7.47, 1.86, 0.55)
  instrument(k, -7.14, 0.91, -7.47)
  pcb(k, -6.37, 0.91, -7.45, 0.21)
  board(-6.73, 1.91, -7.94, 1.80, 0.88, { kind: 'scope' })
  backDisplay(k, 'scope', true)
  cabinets(k, 6.05, -6.10, 2.02, 0.81)
  toolbox(k, 5.50, 0.91, -6.1, 0.67, hub.mark)
  printer(k, 6.54, 0.91, -6.11, 0xc67949)
  bench(k, 9.01, -5.31, 1.34, 0.78, 0.66)
  toolbox(k, 8.99, 0.66, -5.31, 0.97, 0x414948, 0.60)
}

function robot(k, x, y, z, hand = 1, size = 1) {
  const { cyl, part, rod, box } = k
  cyl('dark', x, y, z, 0.36 * size, 0.067 * size)
  cyl('steel', x, y + 0.064 * size, z, 0.27 * size, 0.19 * size)
  const local = ([dx, dy, dz]) => [x + dx * hand * size, y + dy * size, z + dz * size]
  const joints = [[0, 0.25, 0], [-0.28, 0.67, 0.02], [0.082, 0.86, 0.20], [0.34, 0.68, 0.24], [0.37, 0.52, 0.25]]
  const color = 0xe18137
  for (const [i, joint] of joints.entries()) {
    const p = local(joint)
    if (i > 0) rod(i === 4 ? 'steel' : 'enamel', ...local(joints[i - 1]), ...p, (i === 4 ? 0.066 : 0.13) * size, i === 4 ? undefined : color)
    const diameter = (0.17 - i * 0.021) * size
    part('ball', i % 2 ? 'dark' : 'enamel', p[0], p[1] - diameter / 2, p[2], diameter, diameter, diameter, 0, i % 2 ? undefined : color)
  }
  for (const dz of [-0.041, 0.041]) box('steel', x + hand * 0.37 * size, y + 0.453 * size, z + (0.25 + dz) * size, 0.025 * size, 0.09 * size, 0.021 * size)
}

function boston(k) {
  const { box, board } = k
  testBay(k, 6.04, -6.00, 2.47, 2.54, 0xaabec1)
  bench(k, 6.02, -6.22, 1.99, 1.03, 0.89, 'white')
  robot(k, 5.63, 0.89, -6.22, 1, 0.98)
  robot(k, 6.50, 0.89, -6.22, -1, 0.77)
  backDisplay(k, 'scope', true)
  cabinets(k, 8.90, -5.53, 1.35, 0.76, 1.03, 3, 'white')
  toolbox(k, 8.91, 1.03, -5.49, 0.85, 0xaf5a46)

  mat(k, 5.96, -1.55, 2.32, 2.42, 0xc2d3d3)
  cabinets(k, 6.03, -1.49, 1.97, 0.75, 0.90, 3, 'white')
  robot(k, 6.38, 0.90, -1.52, -1, 0.86)
  instrument(k, 5.50, 0.90, -1.54)
  board(-3.9, 1.84, -7.937, 1.49, 0.97, { title: 'CALIBRATION', subtitle: 'MEASURE / VERIFY / LOG', kind: 'charts' })
}

function dc(k) {
  const { box, board } = k
  mat(k, 6.0, -6.05, 2.44, 2.97, 0x424e5d)
  divider(k, 7.03, -6.40, 2.70, 2.03, 'solid')
  backDisplay(k, 'network', true)
  for (const z of [-6.63, -5.45]) {
    bench(k, 6.02, z, 1.94, 0.62, 0.83)
    for (const x of [5.57, 6.47]) {
      box('dark', x, 0.83, z - 0.17, 0.36, 0.30, 0.055)
      box('LED', x, 0.859, z - 0.134, 0.32, 0.24, 0.023, 0, 0x405363)
      book(k, x, 0.83, z + 0.18, 0.22, 0.16)
    }
  }
  cabinets(k, 9.04, -5.38, 1.26, 0.64, 1.71, 2)
  box('mark', 9.05, 1.48, -5.03, 0.155, 0.126, 0.036)
  // Narrower than the bay so the slat divider at x 6.99 stands clear of the cabinet top.
  cabinets(k, 5.95, -1.37, 1.86, 0.78, 1.12, 3)
  divider(k, 6.99, -1.50, 2.49, 1.55, 'slats')
  board(5.94, 1.46, -1.68, 0.69, 0.46, { kind: 'charts', title: 'VISITOR LOG', subtitle: 'FRONT DESK', screen: true })
  box('dark', 5.94, 1.12, -1.68, 0.12, 0.23, 0.10)
}

function camera(k, x, z, yaw, h) {
  const { box, cyl, rod, part } = k
  const s = Math.sin(yaw)
  const c = Math.cos(yaw)
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3 + yaw
    rod('dark', x, h * 0.74, z, x + Math.sin(angle) * 0.22, 0.024, z + Math.cos(angle) * 0.22, 0.026)
  }
  cyl('steel', x, h * 0.73, z, 0.038, h * 0.27)
  box('dark', x, h, z, 0.15, 0.13, 0.168, yaw)
  part('cyl', 'steel', x + s * 0.095, h + 0.031, z + c * 0.095, 0.096, 0.061, 0.096, yaw, undefined, true, QUARTER_TURN)
  part('ball', 'LED', x + s * 0.132, h + 0.032, z + c * 0.132, 0.072, 0.069, 0.049, yaw, 0x65538f)
}

function losAngeles(k) {
  const { box, board } = k
  mat(k, 5.82, -0.035, 2.57, 5.87, 0x34313e)
  divider(k, 7.06, -0.05, 5.77, 2.44, 'solid')
  board(6.965, 1.66, -0.85, 2.27, 1.07, { yaw: -QUARTER_TURN, kind: 'capture', screen: true })
  for (const x of [5.13, 6.66]) for (const z of [-2.45, 2.48]) camera(k, x, z, Math.atan2(5.9 - x, -z), 1.79 + (z > 0 ? 0.21 : 0))
  for (const x of [5.05, 5.9, 6.75]) for (const z of [-1.6, -0.53, 0.54, 1.61]) {
    box('mark', x, 0.016, z, 0.16, 0.004, 0.025, 0, undefined, false)
    box('mark', x, 0.016, z, 0.025, 0.004, 0.16, 0, undefined, false)
  }
  for (const z of [-2.90, 2.81]) box('mark', 5.82, 0.016, z, 2.26, 0.004, 0.032, 0, undefined, false)
  statusConsole(k, 6.03, -5.64, 2.04, 'CAPTURE PLAYBACK', 'CAMERA SYNC / FRAME REVIEW', 'capture')
  backDisplay(k, 'capture', true)
  for (const z of [-5.73, -4.78, -2.79]) toolbox(k, 9.00, 0, z, 0.92, 0x51465e, 0.63)
  toolbox(k, 9.00, 0.286, -5.73, 0.80, 0x50465e, 0.53)
}

function stool({ cyl }, x, z, color) {
  cyl('steel', x, 0, z, 0.32, 0.042)
  cyl('steel', x, 0.03, z, 0.069, 0.39)
  cyl('enamel', x, 0.40, z, 0.32, 0.064, color)
}

function growthRack(k, x, z, d) {
  const { box } = k
  const levels = [0.30, 0.98, 1.86]
  shelf(k, x, z, 0.86, d, 1.92, levels)
  for (let i = 0; i < levels.length - 1; i++) {
    const y = levels[i]
    box('steel', x, y, z, 0.69, 0.05, d - 0.12)
    box('LED', x - 0.12, levels[i + 1] - 0.056, z, 0.15, 0.021, d - 0.20, 0, 0xdcead3)
    for (const dz of [-0.44, 0, 0.44]) plant(k, x, y + 0.05, z + dz, 0.44 + (dz === 0 ? 0.13 : 0), dz === 0 ? 0x887658 : WHITE)
  }
}

function researchTriangle(k) {
  const { box, board } = k
  mat(k, 8.98, -0.05, 1.50, 5.46, 0x7e9a72)
  growthRack(k, 8.99, -1.66, 1.78)
  growthRack(k, 8.99, 1.66, 1.78)
  plant(k, 8.99, 0, 0.0, 0.94, 0xb07d53)
  divider(k, 7.08, -6.54, 1.90, 1.55, 'slats')
  cabinets(k, 6.05, -6.03, 1.96, 0.82, 0.91, 3, 'white')
  for (const [i, x] of [5.40, 5.80, 6.20, 6.61].entries()) plant(k, x, 0.91, -6.07, 0.60 + i * 0.06, 0x988461)
  backDisplay(k, 'charts')
  board(-3.87, 1.89, -7.94, 1.53, 0.95, { kind: 'charts', title: 'HERBARIUM', subtitle: 'SAMPLES / GROWTH LOG' })

  box('casework', 9.07, 0, -5.30, 1.16, 0.67, 0.76)
  plant(k, 9.08, 0.67, -5.31, 0.94)
}

function windBench(k, x, z) {
  const { box, part, rod } = k
  bench(k, x, z, 2.08, 0.96, 0.90, 'timber')
  for (const zz of [-0.29, 0.29]) {
    for (const sign of [-1, 1]) rod('steel', x + sign * 0.32, 0.90, z + zz, x + sign * 0.118, 1.223, z + zz, 0.055)
    box('dark', x, 0.90, z + zz, 0.75, 0.034, 0.11)
  }
  part('ball', 'enamel', x, 1.17, z, 0.38, 0.25, 1.58, 0, 0xd6dedc)
  part('ball', 'enamel', x, 1.304, z + 0.27, 0.246, 0.148, 0.55, 0, 0x354c55)
  part('wing', 'enamel', x, 1.22, z - 0.05, 1.82, 0.068, 0.62, 0, 0x68918d)
  part('wing', 'enamel', x, 1.31, z + 0.55, 0.66, 0.052, 0.34, 0, 0x68918d)
  part('wing', 'enamel', x, 1.46, z + 0.54, 0.31, 0.049, 0.29, 0, 0x68918d, true, 0, QUARTER_TURN)
}

function denverBoulder(k) {
  const { box, board, part, rod } = k
  testBay(k, 6.02, -1.62, 2.52, 2.76, 0x879594)
  windBench(k, 6.03, -1.61)
  divider(k, 7.04, -1.75, 2.33, 1.69, 'slats')
  board(6.94, 1.36, -1.61, 1.48, 0.66, { yaw: -QUARTER_TURN, kind: 'airfoil' })
  bench(k, 6.05, -6.03, 1.99, 0.84)
  toolbox(k, 5.39, 0.91, -6.07, 0.48, 0xda8a4e)
  const z = -6.11
  box('dark', 6.43, 0.91, z, 0.67, 0.072, 0.51)
  rod('steel', 6.43, 0.95, z, 6.43, 1.39, z, 0.08)
  for (const [r, pz] of [[0.56, z - 0.03], [0.45, z + 0.058], [0.37, z + 0.111]]) part('cyl', 'enamel', 6.43, 1.38 - 0.042, pz, r, 0.085, r, 0, 0x899c9d, true, QUARTER_TURN)
  part('cyl', 'dark', 6.43, 1.36, z + 0.159, 0.25, 0.043, 0.25, 0, undefined, true, QUARTER_TURN)
  backDisplay(k, 'airfoil', true)
  cabinets(k, 8.99, -5.27, 1.33, 0.77, 1.12)
  toolbox(k, 8.99, 1.12, -5.3, 0.73, 0xd4854e)
  shelf(k, 9.02, 0.85, 0.67, 1.63, 2.04, [0.32, 0.94, 1.59])
  for (const y of [0.32, 0.94, 1.59]) for (const dz of [-0.43, 0.11]) toolbox(k, 9.00, y, 0.85 + dz, 0.48, y < 1 ? 0x586361 : 0xb7aa8a, 0.34)
}

function rack({ box }, x, z, w, h, yaw = -QUARTER_TURN) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  function face(slot, dx, y, dz, width, height, depth, color) {
    box(slot, x + dx * c + dz * s, y, z - dx * s + dz * c, width, height, depth, yaw, color)
  }
  face('dark', 0, 0.052, 0, w, h - 0.052, 0.84)
  face('steel', 0, 0, 0, w - 0.06, 0.066, 0.76)
  for (const dx of [-w / 2 + 0.045, w / 2 - 0.045]) face('steel', dx, 0.10, 0.42, 0.068, h - 0.135, 0.047)
  for (let j = 0, y = 0.19; y < h - 0.18; j++, y += 0.149) {
    face('casework', 0, y, 0.43, w - 0.135, 0.132, 0.063)
    for (let v = 0; v < 3; v++) face('dark', -0.095, y + 0.028 + v * 0.029, 0.465, w - 0.41, 0.009, 0.009)
    face('LED', w / 2 - 0.175, y + 0.073, 0.463, 0.045, 0.023, 0.017, j % 3 ? 0x83d3bd : 0xe3b472)
  }
}

function dallasFortWorth(k) {
  const { box, hub, board } = k
  mat(k, 8.98, -0.145, 1.60, 5.86, 0x425a63)
  const cabinetsZ = [-2.46, -1.38, -0.30, 0.78, 1.86]
  for (const z of cabinetsZ) {
    rack(k, 9.0, z, 0.79, 2.32)
    box('steel', 9.19, 2.32, z, 0.091, 0.24, 0.078)
    box('dark', 9.14, 2.50, z, 0.45, 0.041, 0.060)
  }
  for (const x of [8.94, 9.34]) box('steel', x, 2.51, -0.30, 0.065, 0.085, 5.02)
  for (const x of [9.065, 9.17, 9.264]) box('enamel', x, 2.55, -0.30, 0.037, 0.036, 4.97, 0, x > 9.20 ? 0xd8ac5a : hub.mark)
  testBay(k, 6.02, -6.01, 2.42, 2.81, 0x416472)
  for (const x of [5.39, 6.05, 6.71]) rack(k, x, -7.07, 0.57, 1.97, 0)
  statusConsole(k, 6.04, -5.45, 1.96, 'INTEGRATION QUEUE', 'RACK STATE / THERMALS')
  board(6.02, 2.65, -7.94, 2.40, 0.74, { kind: 'network', screen: true })
  bench(k, 6.08, -1.50, 1.95, 0.84)
  instrument(k, 5.57, 0.91, -1.53)
  instrument(k, 6.48, 0.91, -1.56)
  toolbox(k, 9.03, 0, -5.30, 1.08, 0x436873, 0.76)
}

function terminal({ box, part }, x, y, z) {
  box('dark', x, y, z, 0.21, 0.047, 0.24)
  box('steel', x, y + 0.04, z - 0.027, 0.116, 0.101, 0.109)
  part('box', 'dark', x, y + 0.096, z - 0.003, 0.21, 0.047, 0.245, 0, undefined, true, -0.38)
  part('box', 'LED', x, y + 0.126, z - 0.047, 0.15, 0.013, 0.107, 0, 0x62a49b, true, -0.38)
  for (const dx of [-0.046, 0, 0.046]) box('mark', x + dx, y + 0.161, z + 0.047, 0.022, 0.009, 0.019)
}

function atlanta(k) {
  const { box, hub, board } = k
  mat(k, 6.04, -1.37, 2.44, 2.54, 0x8a6072)
  cabinets(k, 6.01, -1.41, 2.05, 0.82, 1.01, 3)
  divider(k, 7.04, -1.66, 2.49, 1.57, 'slats')
  for (const x of [5.37, 5.99, 6.57]) {
    terminal(k, x, 1.01, -1.33)
    box('matte', x + 0.143, 1.012, -1.13, 0.13, 0.008, 0.077, 0.16, 0xd1a95f)
  }
  board(-3.87, 1.85, -7.94, 1.47, 0.92, { title: 'DESIGN SYSTEM', subtitle: 'VOICE / COLOR / TYPE' })
  backDisplay(k, 'charts', true)
  mat(k, 6.00, -5.87, 2.41, 2.10, 0xb68b8c)
  sofa(k, 6.54, -5.87, 1.55, -QUARTER_TURN, 0x845a68)
  table(k, 5.52, -5.86, 0.70, 0.54)
  terminal(k, 5.56, 0.54, -5.87)
  stool(k, 5.60, -6.55, hub.mark)

  plant(k, 9.1, 0, 2.38, 1.13, hub.casework)
  cabinets(k, 9.01, -5.30, 1.31, 0.67, 0.79)
  for (const z of [-5.52, -5.25]) book(k, 9.02, 0.79, z, 0.48, 0.21, 0.17)
}

function siliconSlopes(k) {
  const { box, hub, board } = k
  mat(k, 6.01, -6.06, 2.47, 2.89, 0x8eaaa0)
  for (const [i, z] of [-5.67, -6.16, -6.65].entries()) {
    box('casework', 6.02, 0, z, 1.99, 0.23 * (i + 1), 0.47)
    box('timber', 6.02, 0.23 * (i + 1), z, 2.02, 0.043, 0.49)
    if (i) for (const x of [5.50, 6.49]) box('fabric', x, 0.23 * (i + 1) + 0.043, z, 0.40, 0.054, 0.37, 0, i === 1 ? hub.accent : hub.mark)
  }
  divider(k, 7.06, -6.57, 2.06, 1.57, 'slats')
  backDisplay(k, 'cards')
  plant(k, 8.97, 0, -5.43, 1.26)
  mat(k, 5.95, -1.27, 2.42, 2.88, 0xbc8668)
  for (const z of [-2.10, -0.63]) {
    box('dark', 6.97, 0, z, 0.31, 0.06, 0.065)
    box('steel', 6.98, 0.06, z, 0.061, 1.52, 0.054)
  }
  board(6.96, 1.41, -1.365, 1.62, 0.91, { yaw: -QUARTER_TURN, kind: 'cards', title: 'SPRINT BOARD', subtitle: 'READY / IN PROGRESS / DONE' })
}

// The rear wall and rug define the executive bay without enclosing it.
export const EXECUTIVE_DESK = { x: 6.05, z: -6.42, yaw: -QUARTER_TURN }

function executiveOffice(k, [backdrop, desk, title]) {
  const { x, z } = EXECUTIVE_DESK
  const { box, board, hub } = k
  const walnut = hub.worktop
  const jade = hub.accent
  const brass = hub.mark
  const west = 4.75, east = 7.35, back = -7.92, front = -4.64
  const center = (west + east) / 2
  const middle = (back + front) / 2
  const depth = front - back
  mat(k, center, middle, east - west - 0.08, depth - 0.08, brass)
  box('fabric', center, 0.008, middle, east - west - 0.16, 0.015, depth - 0.16, 0, jade, false)
  box('matte', center, 0, back, east - west, 2.28, 0.09, 0, jade)
  // Distinct surface geometry, not just recoloring the loft's slatted wall.
  if (backdrop === 'slats' || backdrop === 'ribs' || backdrop === 'acoustic') {
    const n = backdrop === 'slats' ? 17 : backdrop === 'ribs' ? 7 : 11
    for (let i = 0; i < n; i++) {
      const h = backdrop === 'acoustic' ? 1.3 + (i % 4) * 0.21 : 2.08
      box('matte', west + (i + 0.5) * (east - west) / n, 0.08, back + 0.064,
        backdrop === 'ribs' ? 0.12 : 0.061, h, 0.046, 0, walnut)
    }
  } else if (backdrop === 'brick') {
    for (let row = 0; row < 13; row++) for (let i = 0; i < 5; i++) {
      const px = west + 0.27 + i * 0.48 + (row % 2 ? 0.12 : 0)
      box('matte', px, 0.09 + row * 0.156, back + 0.063, 0.45, 0.138, 0.053, 0, (i + row) % 3 ? 0x83594a : 0x9b7162)
    }
  } else if (backdrop === 'rack' || backdrop === 'workshop') {
    for (let i = 0; i < 9; i++) {
      const width = backdrop === 'workshop' ? 1.5 + (i % 3) * 0.43 : 2.42 - (i % 2) * 0.1
      box('matte', center, 0.14 + i * 0.225, back + 0.06, width, backdrop === 'rack' ? 0.09 : 0.045, 0.065, 0, walnut)
    }
  } else {
    const nx = backdrop === 'grid' || backdrop === 'pegboard' ? 7 : backdrop === 'panels' ? 3 : backdrop === 'pinboard' ? 2 : 4
    const ny = backdrop === 'pegboard' ? 8 : backdrop === 'grid' ? 5 : backdrop === 'gallery' ? 2 : 3
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const px = west + (i + 0.5) * (east - west) / nx
      const py = 0.10 + j * (2.04 / ny)
      if (backdrop === 'pegboard') k.cyl('enamel', px, py, back + 0.09, 0.067, 0.046, brass)
      else box('matte', px, py, back + 0.068, (east - west) / nx - 0.047, 2.04 / ny - 0.043,
        0.055, 0, (i + 2 * j) % 3 ? walnut : brass)
    }
    if (backdrop === 'garden') {
      for (const px of [west + 0.26, east - 0.26]) plant(k, px, 0, back + 0.34, 0.72, brass)
    }
  }
  board(center, 1.74, back + 0.129, 1.44, 0.46, {
    title, subtitle: 'EXECUTIVE OFFICE', screen: true, live: 'status',
  })
  box('LED', center, 2.21, back + 0.13, 1.61, 0.025, 0.033, 0xffca89)

  if (desk === 'round') k.part('cyl', 'matte', x, 0.69, z, 1.78, 0.06, 1.02, 0, walnut)
  else box('matte', x, 0.69, z, 1.62, 0.06, 0.88, 0, walnut)
  if (desk !== 'round') box('matte', x, 0.683, z + 0.445, 1.59, 0.025, 0.012, 0, brass)
  for (const side of [-1, 1]) {
    const px = x + side * 0.62
    if (desk === 'sled' || desk === 'truss') {
      for (const end of [-1, 1]) k.rod('steel', px, 0.02, z + end * 0.34, px + (desk === 'truss' ? -side * 0.16 : 0), 0.69, z + end * 0.27, 0.055)
    } else if (desk === 'plinth') {
      box('matte', px, 0.06, z + 0.14, 0.26, 0.63, 0.57, 0, jade)
      box('matte', px, 0, z + 0.14, 0.29, 0.065, 0.60, 0, brass)
    } else {
      box('matte', px, 0, z + 0.07, desk === 'pedestal' ? 0.33 : 0.21, 0.69, desk === 'round' ? 0.29 : 0.51, 0, jade)
    }
  }
  box('dark', x - 0.37, 0.75, z + 0.13, 0.37, 0.021, 0.24)
  box('dark', x - 0.37, 0.768, z + 0.24, 0.37, 0.239, 0.025)
  k.cyl('enamel', x + 0.58, 0.75, z + 0.23, 0.17, 0.026, brass)
  k.cyl('enamel', x + 0.58, 0.776, z + 0.23, 0.025, 0.32, brass)
  k.part('shade', 'enamel', x + 0.58, 1.095, z + 0.23, 0.23, 0.135, 0.23, 0, jade)
  book(k, x + 0.25, 0.75, z + 0.06, 0.23, 0.17, -0.12, 'dark')
  plant(k, 6.92, 0, -5.29, 0.75, brass)
}

export function buildLoftExecutiveOffice() {
  const group = new THREE.Group()
  const kit = createKit(group, { worktop: 0x55382b, accent: 0x20473f, mark: 0xc99a58 })
  executiveOffice(kit, LOFT_OFFICE)
  kit.finish()
  return { group, dispose: kit.dispose }
}

export function buildHubInterior(hubId, layout, chair) {
  if (!Object.hasOwn(HUBS, hubId)) throw new RangeError(`No procedural interior for ${hubId}`)
  const hub = HUBS[hubId]
  const group = new THREE.Group()
  group.name = `HQ interior · ${hubId}`
  const kit = createKit(group, hub)
  const windows = glazing(hubId, layout.room)
  shell(kit, { room: layout.room, windows })
  const facade = new THREE.Group()
  const facadeKit = createKit(facade, hub)
  facadeStorey(facadeKit, layout.room)
  facadeKit.finish()
  group.add(facade)
  const furniture = {
    ...kit,
    plant: (...args) => plant(kit, ...args),
    sofa: (...args) => sofa(kit, ...args),
    table: (...args) => table(kit, ...args),
    mat: (...args) => mat(kit, ...args),
    mug: (...args) => mug(kit, ...args),
    book: (...args) => book(kit, ...args),
    stool: (...args) => stool(kit, ...args),
  }
  const program = kit.furnishAroundExecutiveBay(() => buildHubProgram(furniture, hubId))
  desks(kit, layout.desk, program.desks)
  const design = ROOM_DESIGNS[hubId]
  const meetingChairs = meeting(kit, layout, chair, design.meeting)
  kit.furnishAroundExecutiveBay(() => hub.furnish(kit))
  const spots = buildCommons(furniture, program.commons, design.lounge)
  executiveOffice(kit, design.office)
  kit.finish()
  group.add(...meetingChairs)
  const nav = createHubNavigation(layout.room, kit.obstacles)
  return {
    group, facade, desks: program.desks, spots, route: nav.route, windows,
    setBoardView: kit.setBoardView,
    dispose() {
      facadeKit.dispose()
      kit.dispose()
    },
  }
}
