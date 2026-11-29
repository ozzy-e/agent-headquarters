// The social side of each alternate office: authored hangouts where agents that are not working
// spend their time. Each zone builds its furniture into the hub kit (so it also becomes walking
// obstacles) and returns the places people use there.
//
// A place is { x, z, yaw, group } for standing, or { sit: true, pelvis: [x, 0, z], yaw, group }
// for a seat. Backless stools take the walk-in sit-down clip like the desks; seats with a back
// add `approach: [x, z]`, the point in front where people turn and settle back onto them.
// `group` names the hangout, so the cast can send people to join each other or to be alone.
//
// Zones use a local frame: u across, v forward. A zone at yaw 0 has +v along world +z.

const HALF_TURN = Math.PI
const QUARTER_TURN = Math.PI / 2
const SEAT_APPROACH = 0.48 // pelvis to the standing point in front of a seat

// Local (u, v) to world (x, z) for a zone at (x, z) turned by yaw.
function frame(x, z, yaw) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const at = (u, v) => [x + u * c + v * s, z - u * s + v * c]
  return {
    at,
    box: (k, slot, u, y, v, w, h, d, turn = 0, color) => {
      const [px, pz] = at(u, v)
      k.box(slot, px, y, pz, w, h, d, yaw + turn, color)
    },
  }
}

// A seat with a back whose sitter faces `yaw`, the pelvis a little behind the cushion's centre.
function seat(group, [x, z], yaw) {
  const s = Math.sin(yaw)
  const c = Math.cos(yaw)
  const px = x - s * 0.02
  const pz = z - c * 0.02
  return { sit: true, pelvis: [px, 0, pz], yaw, approach: [px + s * SEAT_APPROACH, pz + c * SEAT_APPROACH], group }
}

function stand(group, [x, z], yaw) {
  return { x, z, yaw, group }
}

// --- furniture ---------------------------------------------------------------------------------

function coffeeTable(k, x, z, yaw, w, d) {
  const f = frame(x, z, yaw)
  f.box(k, 'timber', 0, 0.36, 0, w, 0.045, d)
  f.box(k, 'dark', 0, 0.32, 0, w - 0.1, 0.04, d - 0.1)
  for (const u of [-w / 2 + 0.07, w / 2 - 0.07]) for (const v of [-d / 2 + 0.07, d / 2 - 0.07]) f.box(k, 'dark', u, 0, v, 0.04, 0.32, 0.04)
  const [mx, mz] = f.at(-w * 0.22, 0.05)
  k.mug(mx, 0.405, mz)
  const [bx, bz] = f.at(w * 0.18, -0.03)
  k.book(bx, 0.405, bz, 0.24, 0.18, yaw + 0.3)
}

function floorLamp(k, [x, z]) {
  k.cyl('dark', x, 0, z, 0.28, 0.03)
  k.cyl('steel', x, 0.03, z, 0.03, 1.38)
  k.part('shade', 'fabric', x, 1.38, z, 0.36, 0.28, 0.36, 0, 0xf1e6cf)
}

function espresso(k, f, u, y, v) {
  f.box(k, 'dark', u, y, v, 0.5, 0.05, 0.36)
  f.box(k, 'steel', u, y + 0.05, v - 0.06, 0.46, 0.34, 0.22)
  f.box(k, 'dark', u, y + 0.3, v + 0.07, 0.3, 0.05, 0.08)
  for (const du of [-0.11, 0.11]) {
    const [mx, mz] = f.at(u + du, v + 0.1)
    k.mug(mx, y + 0.05, mz, k.hub.mark)
  }
}

// --- zones -------------------------------------------------------------------------------------

// Chair poses are derived from the same furniture descriptions used to draw the lounge.
const LOUNGES = {
  pair: [[0, -1.30, 0, 1.76], [0, 1.30, HALF_TURN, 1.76]],
  sectional: [[0, -1.30, 0, 1.98], [-1.00, 0.32, QUARTER_TURN, 1.30], [0.56, 1.30, HALF_TURN, 0.90]],
  booth: [[0, -1.30, 0, 2.08], [-0.59, 1.30, HALF_TURN, 0.88], [0.59, 1.30, HALF_TURN, 0.88]],
  chairs: [[-0.60, -1.25, 0, 0.84], [0.60, -1.25, 0, 0.84], [-0.60, 1.25, HALF_TURN, 0.84], [0.60, 1.25, HALF_TURN, 0.84]],
}

function lounge(k, { x, z, yaw = 0, cloth = k.hub.accent, rug = k.hub.casework }, group, [layout, tableStyle]) {
  const f = frame(x, z, yaw)
  k.mat(x, z, 3.0, 3.6, rug, yaw)
  if (tableStyle === 'round' || tableStyle === 'oval') {
    k.cyl('steel', x, 0, z, 0.46, 0.37)
    k.part('cyl', 'timber', x, 0.37, z, tableStyle === 'round' ? 0.77 : 1.14, 0.045, 0.77, yaw)
  } else if (tableStyle === 'low-block') {
    f.box(k, 'casework', 0, 0.02, 0, 0.93, 0.32, 0.56)
    f.box(k, 'timber', 0, 0.34, 0, 1.02, 0.049, 0.61)
  } else coffeeTable(k, x, z, yaw, 1.05, 0.56)
  floorLamp(k, f.at(1.2, -1.5))
  const spots = []
  for (const [u, v, turn, width] of LOUNGES[layout]) {
    k.sofa(...f.at(u, v), width, yaw + turn, cloth)
    const [sx, sz] = f.at(u, v)
    const offsets = width > 1.6 ? [-0.38, 0.38] : [0]
    for (const dx of offsets) {
      const facing = yaw + turn
      spots.push(seat(group, [sx + dx * Math.cos(facing), sz - dx * Math.sin(facing)], facing))
    }
  }
  if (layout !== 'sectional') {
    const [px, pz] = f.at(-1.22, -1.52)
    k.plant(px, 0, pz, 0.9, k.hub.mark)
  }
  return spots
}

// Round café table with backless stools: up to four seats. People walk in from behind a stool,
// as at the desks, so leave that run-up clear around the table.
function cafe(k, { x, z, yaw = 0, stools = 4 }, group) {
  k.cyl('steel', x, 0, z, 0.46, 0.035)
  k.cyl('steel', x, 0.035, z, 0.07, 0.68)
  k.cyl('timber', x, 0.715, z, 0.82, 0.035)
  k.mug(x - 0.16, 0.75, z + 0.08, k.hub.mark)
  k.mug(x + 0.18, 0.75, z - 0.1)
  const seats = []
  for (let i = 0; i < stools; i++) {
    const angle = yaw + (i * 2 * HALF_TURN) / stools
    const sx = x + Math.sin(angle) * 0.85
    const sz = z + Math.cos(angle) * 0.85
    k.stool(sx, sz, i % 2 ? k.hub.accent : k.hub.mark)
    seats.push({ sit: true, pelvis: [sx, 0, sz], yaw: angle + HALF_TURN, group })
  }
  return seats
}

// Coffee counter with an espresso machine; people stand at it with a cup. Its back is local -v.
function coffeeBar(k, { x, z, yaw = 0 }, group) {
  const f = frame(x, z, yaw)
  f.box(k, 'casework', 0, 0, 0, 2.1, 0.96, 0.62)
  f.box(k, 'timber', 0, 0.96, 0, 2.18, 0.05, 0.7)
  f.box(k, 'accent', 0, 0.1, 0.315, 2.02, 0.76, 0.02)
  espresso(k, f, -0.5, 1.01, -0.08)
  for (const [i, u] of [0.3, 0.46, 0.62].entries()) {
    const [mx, mz] = f.at(u, -0.14)
    k.mug(mx, 1.01, mz, i === 1 ? k.hub.mark : undefined)
  }
  const [jx, jz] = f.at(0.82, 0.1)
  k.cyl('enamel', jx, 1.01, jz, 0.13, 0.24, 0xe6dfcf)
  return [-0.45, 0.45].map((u) => stand(group, f.at(u, 0.8), yaw + HALF_TURN))
}

// Standing-height table for a quick chat: three places around it.
function highTable(k, { x, z, yaw = 0 }, group) {
  k.cyl('steel', x, 0, z, 0.5, 0.04)
  k.cyl('steel', x, 0.04, z, 0.07, 1.0)
  k.cyl('timber', x, 1.04, z, 0.72, 0.04)
  k.mug(x + 0.1, 1.08, z - 0.08, k.hub.mark)
  return [0, 1, 2].map((i) => {
    const angle = yaw + (i * 2 * HALF_TURN) / 3
    return stand(group, [x + Math.sin(angle) * 0.66, z + Math.cos(angle) * 0.66], angle + HALF_TURN)
  })
}

// Ping-pong table, length along local u; a player at each end.
function pingPong(k, { x, z, yaw = 0 }, group) {
  const f = frame(x, z, yaw)
  const [length, width, top] = [2.74, 1.525, 0.76]
  f.box(k, 'enamel', 0, top - 0.03, 0, length, 0.03, width, 0, 0x2d6aa6)
  f.box(k, 'white', 0, top, 0, length, 0.003, 0.02)
  for (const v of [-width / 2 + 0.01, width / 2 - 0.01]) f.box(k, 'white', 0, top, v, length, 0.003, 0.02)
  for (const u of [-length / 2 + 0.01, length / 2 - 0.01]) f.box(k, 'white', u, top, 0, 0.02, 0.003, width)
  f.box(k, 'dark', 0, top, 0, 0.012, 0.15, width + 0.24)
  for (const u of [-length / 2 + 0.25, length / 2 - 0.25]) {
    for (const v of [-width / 2 + 0.15, width / 2 - 0.15]) f.box(k, 'steel', u, 0, v, 0.04, top - 0.03, 0.04)
  }
  f.box(k, 'enamel', length / 2 - 0.3, top, 0.2, 0.15, 0.012, 0.25, 0.4, 0xc8443a)
  return [-1, 1].map((side) => stand(group, f.at(side * (length / 2 + 0.42), side * 0.12), yaw - side * QUARTER_TURN))
}

// Table football, rods along local u; a player on each side. The cabinet is open on top so the
// pitch and the little players read from above.
function foosball(k, { x, z, yaw = 0 }, group) {
  const f = frame(x, z, yaw)
  for (const u of [-0.38, 0.38]) f.box(k, 'timber', u, 0.62, 0, 0.06, 0.3, 1.44)
  for (const v of [-0.69, 0.69]) f.box(k, 'timber', 0, 0.62, v, 0.7, 0.3, 0.06)
  f.box(k, 'enamel', 0, 0.72, 0, 0.7, 0.02, 1.32, 0, 0x3d8a4d)
  for (const v of [-0.66, 0, 0.66]) f.box(k, 'white', 0, 0.74, v, 0.7, 0.003, 0.02)
  for (const u of [-0.36, 0.36]) for (const v of [-0.62, 0.62]) f.box(k, 'dark', u, 0, v, 0.06, 0.62, 0.06)
  for (const [i, v] of [-0.5, -0.3, -0.1, 0.1, 0.3, 0.5].entries()) {
    const [ax, az] = f.at(-0.62, v)
    const [bx, bz] = f.at(0.62, v)
    k.rod('steel', ax, 0.86, az, bx, 0.86, bz, 0.02)
    f.box(k, 'dark', i % 2 ? -0.66 : 0.66, 0.84, v, 0.12, 0.04, 0.04)
    for (const u of [-0.2, 0, 0.2]) f.box(k, 'enamel', u, 0.76, v, 0.04, 0.12, 0.04, 0, i % 2 ? 0xd8574a : k.hub.mark)
  }
  return [-1, 1].map((side) => stand(group, f.at(side * 0.98, 0), yaw - side * QUARTER_TURN))
}

// Somewhere to stand alone and look out of the street windows (+x).
function view(k, { x, z }, group) {
  return [stand(group, [x, z], QUARTER_TURN)]
}

const ZONES = { lounge, cafe, coffeeBar, highTable, pingPong, foosball, view }

// Builds every zone of a hub's commons and returns its places, grouped by hangout.
export function buildCommons(k, zones, loungeDesign) {
  return zones.flatMap((zone, i) => ZONES[zone.type](k, zone, `${zone.type}-${i}`, loungeDesign))
}
