import { Vector3 } from 'three/webgpu'

const CELL = 0.24
const PADDING = 0.19
const EDGE_GAP = 0.0001
const DIRECTIONS = [[1, 0], [1, 1], [0, 1], [-1, 1]]
const CLEAR = 0
const LEAVE_PADDING = 1
const PROJECT = 2

const contains = (x, z, left, back, right, front) =>
  x >= left && x <= right && z >= back && z <= front

// First contact of a segment with a closed rectangle (or Infinity for a miss).
function contact(ax, az, bx, bz, left, back, right, front) {
  if (Math.max(ax, bx) < left || Math.min(ax, bx) > right ||
      Math.max(az, bz) < back || Math.min(az, bz) > front) return Infinity
  let enter = 0
  let exit = 1
  if (ax !== bx) {
    const a = (left - ax) / (bx - ax)
    const b = (right - ax) / (bx - ax)
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
  }
  if (az !== bz) {
    const a = (back - az) / (bz - az)
    const b = (front - az) / (bz - az)
    enter = Math.max(enter, Math.min(a, b))
    exit = Math.min(exit, Math.max(a, b))
  }
  return enter <= exit ? enter : Infinity
}

// The room and obstacles are fixed for a selected interior. A null route means
// the destination is inaccessible; a successful route always ends at a standable point.
export function createHubNavigation(room, obstacles) {
  const left = room.left + PADDING
  const right = room.right - PADDING
  const back = room.back + PADDING
  const front = room.front - PADDING
  const cols = Math.max(0, Math.ceil((right - left) / CELL))
  const rows = Math.max(0, Math.ceil((front - back) / CELL))
  const size = cols * rows
  const stepX = (right - left) / cols
  const stepZ = (front - back) / rows
  const xAt = (i) => left + (i % cols + 0.5) * stepX
  const zAt = (i) => back + (Math.floor(i / cols) + 0.5) * stepZ
  const insideRoom = (x, z) => contains(x, z, left, back, right, front)
  const solid = (x, z) => obstacles.some(([l, b, r, f]) => contains(x, z, l, b, r, f))

  function canStand(x, z) {
    if (!insideRoom(x, z)) return false
    for (const [l, b, r, f] of obstacles) {
      if (contains(x, z, l - PADDING, b - PADDING, r + PADDING, f + PADDING)) return false
    }
    return true
  }

  // A seated person's standing pose can start in a padded chair margin. Only the
  // margins already overlapping that endpoint are relaxed; physical boxes never are.
  function clearLine(ax, az, bx, bz, mode = CLEAR) {
    for (const [l, b, r, f] of obstacles) {
      const overlaps = mode !== CLEAR && contains(ax, az, l - PADDING, b - PADDING, r + PADDING, f + PADDING)
      if (overlaps && mode === PROJECT) continue
      const pad = overlaps ? 0 : PADDING
      if (contact(ax, az, bx, bz, l - pad, b - pad, r + pad, f + pad) !== Infinity) return false
    }
    return true
  }

  const cells = new Uint8Array(size)
  const edges = new Uint8Array(size)
  const offsets = new Int32Array(8)
  for (let i = 0; i < size; i++) cells[i] = canStand(xAt(i), zAt(i))
  for (let d = 0; d < DIRECTIONS.length; d++) {
    const [dx, dz] = DIRECTIONS[d]
    const offset = dz * cols + dx
    offsets[d] = offset
    offsets[d + 4] = -offset
    for (let i = 0; i < size; i++) {
      if (!cells[i]) continue
      const col = i % cols + dx
      if (col < 0 || col >= cols) continue
      const j = i + offset
      if (!cells[j] || (dx && dz && (!cells[i + dx] || !cells[i + dz * cols]))) continue
      if (!clearLine(xAt(i), zAt(i), xAt(j), zAt(j))) continue
      edges[i] |= 1 << d
      edges[j] |= 1 << (d + 4)
    }
  }

  const component = new Int32Array(size)
  const queue = new Int32Array(size)
  let nextComponent = 0
  for (let i = 0; i < size; i++) {
    if (!cells[i] || component[i]) continue
    component[i] = ++nextComponent
    queue[0] = i
    let tail = 1
    for (let head = 0; head < tail; head++) {
      const cell = queue[head]
      for (let d = 0; d < offsets.length; d++) {
        if (!(edges[cell] & (1 << d))) continue
        const neighbor = cell + offsets[d]
        if (component[neighbor]) continue
        component[neighbor] = nextComponent
        queue[tail++] = neighbor
      }
    }
  }

  const starts = new Int32Array(nextComponent + 1)
  const startDistances = new Float64Array(starts.length)
  // The nearest grid cell of each component that the start can see. From a clearance margin only
  // the margins around the start are relaxed; from inside a box (a person who ended up a little
  // inside a seat or desk), the boxes around the start are too, so they can always step out.
  function setStartAnchors(x, z, mode) {
    starts.fill(-1)
    startDistances.fill(Infinity)
    for (let i = 0; i < size; i++) {
      const area = component[i]
      if (!area) continue
      const cx = xAt(i)
      const cz = zAt(i)
      const distance = (cx - x) ** 2 + (cz - z) ** 2
      if (distance >= startDistances[area] || !clearLine(x, z, cx, cz, mode)) continue
      starts[area] = i
      startDistances[area] = distance
    }
  }

  function nearestAnchor(x, z, mode, requireStart) {
    let nearest = -1
    let best = Infinity
    for (let i = 0; i < size; i++) {
      const area = component[i]
      if (!area || (requireStart && starts[area] === -1)) continue
      const cx = xAt(i)
      const cz = zAt(i)
      const distance = (cx - x) ** 2 + (cz - z) ** 2
      if (distance >= best || !clearLine(x, z, cx, cz, mode)) continue
      nearest = i
      best = distance
    }
    return nearest
  }

  function project(x, z, y, anchor) {
    const ax = xAt(anchor)
    const az = zAt(anchor)
    const bx = Math.min(right, Math.max(left, x))
    const bz = Math.min(front, Math.max(back, z))
    let first = Infinity
    for (const [l, b, r, f] of obstacles) {
      first = Math.min(first, contact(ax, az, bx, bz, l - PADDING, b - PADDING, r + PADDING, f + PADDING))
    }
    if (first === Infinity) return new Vector3(bx, y, bz)
    const t = Math.max(0, first - EDGE_GAP / Math.hypot(bx - ax, bz - az))
    return new Vector3(ax + (bx - ax) * t, y, az + (bz - az) * t)
  }

  const previous = new Int32Array(size)
  function route(from, to) {
    const startClear = canStand(from.x, from.z)
    const endClear = canStand(to.x, to.z)
    if (startClear && endClear && clearLine(from.x, from.z, to.x, to.z)) return [to.clone()]
    if (!contains(from.x, from.z, room.left, room.back, room.right, room.front)) return null
    // An exact endpoint can see multiple grid components. Consider all of them
    // before concluding that the nearest grid anchors are disconnected.
    setStartAnchors(from.x, from.z, startClear ? CLEAR : solid(from.x, from.z) ? PROJECT : LEAVE_PADDING)
    const endSolid = !endClear && solid(to.x, to.z)
    // Inside furniture, determine its nearest side before testing reachability. In
    // a clearance margin, only consider reachable anchors with a clear physical approach.
    const end = nearestAnchor(to.x, to.z, endClear ? CLEAR : endSolid ? PROJECT : LEAVE_PADDING, !endSolid)
    if (end === -1) return null
    const start = starts[component[end]]
    if (start === -1) return null
    const destination = endClear ? to.clone() : project(to.x, to.z, to.y, end)

    previous.fill(-1)
    previous[start] = start
    queue[0] = start
    let tail = 1
    for (let head = 0; head < tail && previous[end] === -1; head++) {
      const cell = queue[head]
      for (let d = 0; d < offsets.length; d++) {
        if (!(edges[cell] & (1 << d))) continue
        const neighbor = cell + offsets[d]
        if (previous[neighbor] !== -1) continue
        previous[neighbor] = cell
        queue[tail++] = neighbor
      }
    }

    // Reuse the search queue for the reverse chain; only output visible turns.
    let count = 0
    for (let cell = end; cell !== start; cell = previous[cell]) queue[count++] = cell
    if (startClear) queue[count++] = start
    const points = []
    let x = from.x
    let z = from.z
    if (!startClear) {
      x = xAt(start)
      z = zAt(start)
      points.push(new Vector3(x, to.y, z))
    }
    while (count && !clearLine(x, z, destination.x, destination.z)) {
      let i = 0
      while (i < count - 1 && !clearLine(x, z, xAt(queue[i]), zAt(queue[i]))) i++
      const cx = xAt(queue[i])
      const cz = zAt(queue[i])
      if (x !== cx || z !== cz) points.push(new Vector3(cx, to.y, cz))
      x = cx
      z = cz
      count = i
    }
    const last = points[points.length - 1]
    if (!last || !last.equals(destination)) points.push(destination)
    return points
  }

  return { route, canStand }
}
