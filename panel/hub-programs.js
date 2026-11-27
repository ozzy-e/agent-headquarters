const BACK = -Math.PI / 2 // Chair directions, using the live fixture's Three.js yaw.
const FRONT = Math.PI / 2
const LEFT = 0
const RIGHT = Math.PI
// Social zones face their front (local +v) along their yaw; INWARD turns it away from the
// street windows, into the room.
const INWARD = -Math.PI / 2
const ALONG = Math.PI / 2

const stations = (x, zs, yaw) => zs.map((z) => ({ x, z, yaw }))
const consoles = (xs, z, yaw) => xs.map((x) => ({ x, z, yaw }))
const poses = (points) => points.map(([x, z, yaw]) => ({ x, z, yaw }))

// The open front corner by the street windows: a lounge against the glass and a café table
// between it and the entrance. Hubs add a coffee bar, a chat table and a game where they have room.
const frontCommons = (z = 4.15) => [
  { type: 'lounge', x: 7.75, z, yaw: INWARD },
  { type: 'cafe', x: 4.0, z: 4.1 },
]

// Straight planar members, used where a piece must align to two authored endpoints.
function chord({ box }, slot, x0, z0, x1, z1, y, h, d, color) {
  const dx = x1 - x0
  const dz = z1 - z0
  box(slot, (x0 + x1) / 2, y, (z0 + z1) / 2, Math.hypot(dx, dz), h, d, -Math.atan2(dz, dx), color)
}

function glazing({ box, glass }, x, z, w, h, yaw, sill = 0.14, frame = 'steel') {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  for (const dx of [-w / 2, 0, w / 2]) box(frame, x + dx * c, sill, z - dx * s, 0.048, h, 0.062, yaw)
  for (const y of [sill, sill + h - 0.05]) box(frame, x, y, z, w, 0.05, 0.062, yaw)
  glass(x, sill + h / 2, z, w - 0.05, h - 0.10, yaw)
}

function bayArea(k) {
  const { box, mat } = k
  // Three double-sided fabrication teams, with their cable spines between the desktops.
  const pods = [[-6.65, -5.95, -4.20], [-3.36, -1.20, 0.55], [-6.65, 2.30, 4.05]]
  const desks = pods.flatMap(([x, a, b]) => [
    ...stations(x - 0.57, [a, b], LEFT), ...stations(x + 0.57, [a, b], RIGHT),
  ])
  for (const [x, a, b] of pods) {
    mat(x, (a + b) / 2, 4.06, b - a + 1.72, 0x8da9a1)
    box('steel', x, 0.015, (a + b) / 2, 0.111, 0.77, b - a + 1.36)
    box('accent', x, 0.785, (a + b) / 2, 0.128, 0.19, b - a + 1.34)
  }

  // Open loading face and glass return around the existing printer bay.
  const [west, east, rear, front] = [4.66, 7.52, -3.13, -0.11]
  for (const x of [west, east]) for (const z of [rear, front]) box('dark', x, 0, z, 0.11, 2.63, 0.11)
  for (const x of [west, east]) box('steel', x, 2.54, (rear + front) / 2, 0.12, 0.15, front - rear)
  for (const z of [rear, front]) box('steel', (west + east) / 2, 2.54, z, east - west, 0.15, 0.12)
  glazing(k, east, -1.62, 2.91, 2.36, FRONT, 0.15)
  glazing(k, 6.08, rear, 2.70, 2.36, 0, 0.15)
  for (const z of [-2.47, -1.62, -0.77]) box('LED', 6.09, 2.50, z, 2.76, 0.046, 0.065, 0, 0xe2f1e4, false)

  // Wall-mounted sheet stock and job rails leave the western cross-aisle open.
  for (const x of [-8.08, -6.46, -4.84, -3.22]) {
    box('casework', x, 0.42, -7.79, 1.55, 2.14, 0.24)
    box('mark', x, 2.33, -7.656, 1.47, 0.066, 0.032)
    for (const dy of [0.38, 0.70, 1.02, 1.34]) box('steel', x, 0.59 + dy, -7.64, 1.38, 0.033, 0.052)
  }
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: 9.35, z: -1.4, yaw: INWARD },
      { type: 'highTable', x: 8.45, z: -3.8 },
      { type: 'pingPong', x: 1.6, z: -1.3, yaw: ALONG },
      { type: 'view', x: 9.25, z: 0.9 },
    ],
  }
}

function seattle(k) {
  const { box, hub, mat } = k
  // The two console banks step apart to feed a broad approach to the north-west commons.
  const desks = [
    ...consoles([-8.05, -6.30], -2.50, FRONT), ...consoles([-7.88, -6.13], 0.76, FRONT),
    ...consoles([-7.46, -5.71], 3.95, FRONT), ...consoles([-3.50, -1.77, -0.04], -0.90, FRONT),
    ...consoles([-3.32, -1.59, 0.14], 2.05, FRONT),
  ]
  mat(-6.8, -5.78, 5.6, 3.4, 0x7e7365)
  for (const [i, z] of [-5.43, -6.01, -6.59].entries()) {
    const h = 0.19 * (i + 1)
    box('casework', -3.87, 0.016, z, 2.65, h, 0.58)
    box('timber', -3.87, h + 0.016, z, 2.69, 0.045, 0.59)
    if (i > 0) box('fabric', -3.87, h + 0.061, z - 0.08, 2.35, 0.075, 0.39, 0, 0x517977)
  }
  // L-shaped coffee bar opposite the stepped cork-and-felt seating.
  box('casework', -8.64, 0.016, -6.12, 0.80, 1.00, 2.04)
  box('timber', -8.64, 1.016, -6.12, 0.95, 0.08, 2.11)
  box('casework', -7.77, 0.016, -5.42, 1.04, 1.00, 0.64)
  box('timber', -7.76, 1.016, -5.42, 1.08, 0.08, 0.72)
  for (const x of [-8.78, -7.95, -7.12, -6.29]) box('timber', x, 2.54, -6.62, 0.13, 0.22, 2.57)
  // Cantilevered canopy fixed to a ribbed back bar, with light in the leading edge.
  box('casework', -7.52, 2.67, -7.88, 2.67, 0.22, 0.21)
  box('timber', -7.52, 2.58, -5.39, 2.67, 0.13, 0.12)
  box('LED', -7.52, 2.565, -5.39, 2.52, 0.014, 0.067, 0, 0xf7dabc, false)
  for (const x of [-5.22, -3.03]) {
    for (let i = 0; i < 5; i++) box('timber', x + i * 0.112, 0.75, -7.78, 0.064, 1.90, 0.21, 0, hub.worktop)
  }
  // A faceted overhead operations sign frames, but does not hide, the specialist controls.
  chord(k, 'accent', 4.64, -6.72, 5.06, -7.24, 2.38, 0.55, 0.13)
  chord(k, 'casework', 5.06, -7.24, 7.13, -7.24, 2.38, 0.55, 0.13)
  chord(k, 'accent', 7.13, -7.24, 7.56, -6.72, 2.38, 0.55, 0.13)
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: 9.35, z: -1.6, yaw: INWARD },
      { type: 'highTable', x: 6.4, z: -1.2 },
      { type: 'pingPong', x: 3.2, z: -2.4 },
      { type: 'view', x: 9.25, z: 0.9 },
    ],
  }
}

function austin(k) {
  const { box, rod, mat } = k
  const desks = [
    ...stations(-6.29, [-2.32, -0.67, 0.98, 2.63, 4.28], LEFT),
    ...stations(-2.00, [-2.22, -0.57, 1.08, 2.73], RIGHT),
    ...consoles([-4.26, -2.63, -1.00], 4.18, FRONT),
  ]
  // The two open faces of the weld cell have unobstructed approach to the timber assembly bench.
  mat(-7.25, -5.29, 4.12, 3.62, 0xa49279)
  box('timber', -7.41, 0.84, -5.30, 1.88, 0.096, 1.27)
  for (const x of [-8.20, -6.62]) {
    for (const z of [-5.82, -4.78]) box('dark', x, 0.017, z, 0.10, 0.83, 0.10)
    box('dark', x, 0.21, -5.30, 0.075, 0.10, 1.11)
  }
  box('dark', -7.41, 0.22, -5.30, 1.67, 0.085, 0.11)
  box('casework', -9.23, 0, -6.00, 0.45, 2.39, 2.28)
  for (const z of [-6.75, -6.25, -5.75, -5.25]) box('timber', -8.983, 0.22, z, 0.063, 1.94, 0.43)
  for (const y of [0.5, 1.15, 1.80]) box('dark', -8.934, y, -6.0, 0.062, 0.038, 2.13)

  // Paired structural frames carry the overhead orange tool beam to both shop bays.
  for (const [x0, x1, z0, z1] of [[-9.31, -5.48, -6.91, -3.73], [4.52, 7.54, -3.23, 0.10]]) {
    for (const z of [z0, z1]) {
      for (const x of [x0, x1]) {
        box('dark', x, 0, z, 0.14, 2.78, 0.14)
        box('steel', x, 0, z, 0.26, 0.044, 0.26)
        rod('dark', x, 2.19, z, x + (x === x0 ? 0.58 : -0.58), 2.68, z, 0.055)
      }
      box('accent', (x0 + x1) / 2, 2.70, z, x1 - x0 + 0.17, 0.19, 0.17)
      box('steel', (x0 + x1) / 2, 2.65, z, x1 - x0 + 0.17, 0.049, 0.22)
    }
    for (const x of [x0 + 0.35, x1 - 0.35]) box('steel', x, 2.86, (z0 + z1) / 2, 0.095, 0.09, z1 - z0)
    for (const z of [z0 + 0.08, z1 - 0.08]) box('mark', (x0 + x1) / 2, 0.019, z, x1 - x0 - 0.22, 0.006, 0.051, 0, undefined, false)
  }
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: 9.35, z: -1.6, yaw: INWARD },
      { type: 'highTable', x: 8.45, z: -3.9 },
      { type: 'pingPong', x: 1.9, z: -1.3, yaw: ALONG },
      { type: 'view', x: 9.25, z: 0.9 },
    ],
  }
}

function boston(k) {
  const { box, mat } = k
  const xs = [-2.55, -0.86, 0.83]
  const desks = [
    ...stations(-8.27, [-6.42, -4.76, -3.10, -1.44, 0.22, 1.88], RIGHT),
    ...consoles(xs, -2.90, FRONT), ...consoles(xs, 1.20, BACK),
  ]
  // An offset clean corridor, with near and far gaps rather than opaque room fronts.
  mat(-4.89, -3.06, 1.92, 8.84, 0x9aacb0)
  for (const [x, panels] of [
    [-5.97, [[-6.24, 2.45], [-2.33, 2.84], [1.77, 2.56]]],
    [-3.78, [[-5.75, 2.39], [-2.64, 1.42], [1.62, 1.72]]],
  ]) {
    for (const [z, w] of panels) {
      box('white', x, 0, z, 0.106, 0.18, w + 0.05)
      glazing(k, x, z, w, 2.30, FRONT, 0.18)
      box('white', x, 2.48, z, 0.15, 0.17, w + 0.04)
      box('mark', x, 1.07, z, 0.072, 0.054, w - 0.07)
    }
  }
  for (const z of [-4.62, -0.48, 2.98]) {
    box('white', -4.88, 2.62, z, 2.34, 0.15, 0.16)
    box('LED', -4.88, 2.591, z, 2.08, 0.03, 0.11, 0, 0xddf2ed, false)
  }
  // Rear pass-through casework, integrated with the wall instead of floating in the circulation loop.
  box('casework', -6.95, 0, -7.64, 1.72, 2.31, 0.59)
  for (const x of [-7.50, -6.95, -6.40]) {
    box('steel', x, 0.90, -7.326, 0.51, 1.31, 0.048)
    box('dark', x, 1.40, -7.29, 0.42, 0.56, 0.035)
    box('matte', x, 1.43, -7.27, 0.35, 0.50, 0.010, 0, 0xb0ccc9)
  }
  mat(-0.79, -0.87, 5.28, 5.20, 0xb5c4c4)
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: 9.35, z: -1.6, yaw: INWARD },
      { type: 'highTable', x: 8.4, z: -3.9 },
      { type: 'pingPong', x: 3.3, z: -1.4, yaw: ALONG },
      { type: 'view', x: 9.25, z: 0.9 },
    ],
  }
}

function dc(k) {
  const { box, board, mat } = k
  const desks = [
    ...stations(-8.35, [-3.53, -1.78, -0.03, 1.72], RIGHT),
    ...stations(-0.66, [-3.30, -1.55, 0.20, 1.95], LEFT),
    ...consoles([-7.32, -5.57, -3.82, -2.07], 3.86, FRONT),
  ]
  mat(-4.47, -0.80, 7.38, 7.61, 0x515e6c)
  // Video wall, low stage and splayed acoustic wings form a shallow briefing theater.
  box('dark', -5.65, 0, -6.50, 6.49, 0.20, 2.55)
  box('timber', -5.65, 0.20, -6.56, 6.47, 0.045, 2.33)
  box('casework', -5.65, 0.014, -5.10, 4.20, 0.085, 0.27)
  box('mark', -5.65, 0.099, -5.09, 4.21, 0.018, 0.037)
  box('dark', -5.65, 0.245, -7.63, 6.43, 2.54, 0.35)
  const screenKinds = ['network', 'charts', 'scope']
  for (const [i, x] of [-7.59, -5.65, -3.71].entries()) board(x, 1.71, -7.434, 1.80, 1.08, { kind: screenKinds[i], screen: true })
  for (const side of [-1, 1]) {
    const x = -5.65 + side * 3.06
    chord(k, 'casework', x, -7.47, x + side * 0.53, -6.39, 0.245, 2.32, 0.19)
    for (let i = 0; i < 9; i++) {
      const f = (i + 0.5) / 9
      box('timber', x + side * 0.53 * f - side * 0.11, 0.43, -7.47 + 1.08 * f, 0.061, 1.91, 0.075)
    }
  }
  for (const x of [-6.33, -2.69]) box('mark', x, 0.018, -0.73, 0.033, 0.006, 6.8, 0, undefined, false)
  for (const z of [-4.13, 2.67]) box('mark', -4.51, 0.018, z, 3.67, 0.006, 0.033, 0, undefined, false)
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: 9.35, z: -1.6, yaw: INWARD },
      { type: 'highTable', x: 8.4, z: -3.85 },
      { type: 'pingPong', x: 2.6, z: -1.4, yaw: ALONG },
      { type: 'view', x: 9.25, z: 0.9 },
    ],
  }
}

function losAngeles(k) {
  const { box, rod, mat } = k
  const xs = [-8.61, -6.88, -5.15, -3.42]
  const desks = [
    ...consoles(xs, -6.13, BACK), ...consoles(xs, -5.06, FRONT),
    ...stations(-1.78, [-2.53, -0.75, 1.03, 2.81], RIGHT),
  ]
  // Large, low capture stage with an open front and a tall cyclorama at the rear.
  box('dark', -6.56, 0, 1.29, 5.11, 0.12, 7.16)
  box('matte', -6.56, 0.12, 1.29, 5.03, 0.024, 7.10, 0, 0x30283b)
  box('casework', -6.56, 0.144, -2.14, 5.00, 2.46, 0.28)
  box('dark', -6.56, 0.145, -1.94, 4.97, 0.23, 0.15)
  box('dark', -6.56, 0.344, -2.01, 4.97, 2.13, 0.055)
  box('casework', -8.97, 0.144, -1.54, 0.25, 2.22, 0.96)
  for (const x of [-8.60, -7.60, -6.60, -5.60, -4.60]) {
    for (const z of [-0.77, 0.22, 1.21, 2.20, 3.19]) {
      box('mark', x, 0.146, z, 0.17, 0.005, 0.022, 0, undefined, false)
      box('mark', x, 0.147, z, 0.022, 0.005, 0.16, 0, undefined, false)
    }
  }
  for (const x of [-8.91, -4.20]) for (const z of [-1.94, 3.82]) {
    box('dark', x, 0.144, z, 0.098, 2.63, 0.098)
    box('steel', x, 0.145, z, 0.24, 0.034, 0.24)
  }
  for (const x of [-8.91, -4.20]) {
    for (const y of [2.57, 2.76]) box('steel', x, y, 0.94, 0.062, 0.043, 5.80)
    for (let i = 0; i < 8; i++) {
      const z = -1.94 + 0.72 * i
      rod('steel', x, 2.60, z, x, 2.77, z + 0.72, 0.031)
    }
  }
  for (const z of [-1.94, 0.94, 3.82]) {
    box('dark', -6.56, 2.73, z, 4.76, 0.085, 0.095)
    for (const x of [-7.74, -5.36]) {
      box('dark', x, 2.54, z, 0.47, 0.19, 0.26)
      box('LED', x, 2.521, z, 0.39, 0.022, 0.21, 0, 0xceabd9, false)
    }
  }
  // A slim exterior baffle line shades the editing screens while leaving their chair side open.
  mat(-1.32, 0.17, 2.42, 7.06, 0x655576)
  for (const z of [-2.55, -0.76, 1.03, 2.84]) {
    box('dark', -2.39, 0, z, 0.15, 0.075, 1.45)
    box('fabric', -2.39, 0.075, z, 0.096, 1.35, 1.43, 0, 0x534565)
    box('timber', -2.39, 1.425, z, 0.099, 0.045, 1.43)
  }
  return {
    desks,
    commons: [
      { type: 'lounge', x: 7.75, z: 4.3, yaw: INWARD },
      { type: 'cafe', x: 4.0, z: 4.1 },
      { type: 'coffeeBar', x: 9.35, z: 0.4, yaw: INWARD },
      { type: 'highTable', x: 8.3, z: -1.6 },
      { type: 'pingPong', x: 2.0, z: -0.6, yaw: ALONG },
      { type: 'view', x: 9.25, z: 2.3 },
    ],
  }
}

function researchTriangle(k) {
  const { box, rod, plant, hub, mat } = k
  const desks = [
    ...stations(-8.05, [-5.81, -3.81, -1.81, 0.19, 2.19], RIGHT),
    ...stations(-1.59, [-3.29, -1.45, 0.39, 2.23, 4.07], RIGHT),
    ...consoles([-8.31, -6.60], 4.69, BACK),
  ]
  // A continuous, gabled greenhouse spine. Narrow planting beds preserve circulation along both sides.
  mat(-4.62, -1.16, 1.75, 11.22, 0x919a72)
  const frames = [-6.53, -3.79, -0.96, 1.86, 4.65]
  for (const z of frames) {
    for (const x of [-5.29, -3.95]) box('accent', x, 0, z, 0.082, 2.44, 0.082)
    rod('steel', -5.29, 2.41, z, -4.62, 2.95, z, 0.047)
    rod('steel', -4.62, 2.95, z, -3.95, 2.41, z, 0.047)
    box('steel', -4.62, 2.36, z, 1.37, 0.049, 0.075)
  }
  for (const x of [-5.29, -3.95]) box('steel', x, 2.43, -0.94, 0.058, 0.063, 11.18)
  box('accent', -4.62, 2.92, -0.94, 0.061, 0.065, 11.18)
  for (const [i, z] of [-5.15, -2.38, 0.45, 3.25].entries()) {
    glazing(k, i % 2 ? -5.29 : -3.95, z, 2.60, 1.63, FRONT, 0.78)
    box('casework', -4.62, 0.099, z, 0.76, 0.64, 2.12)
    box('timber', -4.62, 0.73, z, 0.86, 0.08, 2.22)
    box('matte', -4.62, 0.808, z, 0.71, 0.028, 2.03, 0, 0x74634a)
    for (let j = 0; j < 4; j++) {
      plant(-4.62 + (j % 2 ? 0.12 : -0.12), 0.834, z - 0.75 + j * 0.50, j % 2 ? 0.63 : 0.78, hub.casework)
    }
    box('LED', -4.62, 2.16, z, 0.21, 0.06, 2.10, 0, 0xdde8c6, false)
    for (const dz of [-0.84, 0.84]) rod('steel', -4.62, 2.21, z + dz, -4.62, 2.93, z + dz, 0.023)
  }
  // Back-wall potting cabinet with a sawtooth tile backsplash.
  box('casework', -4.62, 0, -7.63, 3.54, 0.91, 0.67)
  box('timber', -4.62, 0.91, -7.62, 3.63, 0.07, 0.70)
  for (let i = 0; i < 12; i++) {
    const x = -6.28 + 0.30 * i
    const h = x > -4.90 ? 0.34 : 0.79 + (i % 3) * 0.08
    box('white', x, 0.98, -7.91, 0.27, h, 0.10)
  }
  return {
    desks,
    commons: [
      { type: 'lounge', x: 7.75, z: 4.2, yaw: INWARD },
      { type: 'cafe', x: 4.0, z: 4.1 },
      { type: 'coffeeBar', x: 6.0, z: 1.5, yaw: RIGHT },
      { type: 'highTable', x: 3.4, z: -1.0 },
      { type: 'pingPong', x: 5.4, z: -2.6 },
    ],
  }
}

function denverBoulder(k) {
  const { box, part, rod, mat } = k
  const desks = poses([
    [-8.10, -6.30, -0.11], [-7.98, -4.57, -0.08], [-7.87, -2.84, -0.06],
    [-7.79, -1.11, -0.04], [-7.73, 0.62, -0.02], [-7.69, 2.35, LEFT],
    [-1.55, -3.22, RIGHT - 0.12], [-1.42, -1.42, RIGHT], [-1.55, 0.38, RIGHT + 0.12],
    [-6.60, 4.02, FRONT - 0.10], [-4.80, 4.27, FRONT], [-3.00, 4.02, FRONT + 0.10],
  ])
  // A framed hangar tunnel with a central, unobstructed model runway.
  mat(-3.63, -2.04, 2.83, 9.86, 0x737d7b)
  for (const x of [-5.03, -2.23]) box('mark', x, 0.018, -2.04, 0.045, 0.007, 9.86, 0, undefined, false)
  for (const z of [-6.14, -4.55, -2.96, -1.37, 0.22, 1.81]) box('white', -3.63, 0.018, z, 0.055, 0.007, 0.70, 0, undefined, false)
  for (const z of [-6.94, -2.73, 1.48]) {
    for (const x of [-6.55, 1.34]) {
      box('steel', x, 0, z, 0.16, 2.71, 0.22)
      box('accent', x, 0, z, 0.23, 0.39, 0.27)
    }
    for (const y of [2.55, 2.99]) box('steel', -2.605, y, z, 7.95, 0.082, 0.14)
    for (let i = 0; i < 10; i++) {
      const a = -6.55 + i * 0.789
      rod('steel', a, i % 2 ? 3.03 : 2.59, z, a + 0.789, i % 2 ? 2.59 : 3.03, z, 0.059)
    }
  }
  for (const x of [-6.55, -3.63, 1.34]) box('dark', x, 3.005, -2.73, 0.099, 0.099, 8.51)
  // Suspended research glider; the wing primitive keeps the swept edge readable in the cutaway.
  part('ball', 'enamel', -3.63, 2.32, -0.58, 0.37, 0.34, 2.54, 0, 0xd6e5e1)
  part('ball', 'dark', -3.63, 2.57, -0.12, 0.23, 0.14, 0.61)
  part('wing', 'enamel', -3.63, 2.47, -0.54, 3.53, 0.078, 1.19, 0, 0x78aaa3)
  part('wing', 'enamel', -3.63, 2.52, -1.57, 0.95, 0.06, 0.48, 0, 0x78aaa3)
  part('wing', 'enamel', -3.63, 2.64, -1.58, 0.35, 0.046, 0.44, 0, 0x78aaa3, true, 0, FRONT)
  for (const z of [-1.26, -0.04]) rod('steel', -3.63, 2.62, z, -3.63, 3.026, z, 0.022)

  box('dark', -5.58, 0, -7.82, 6.59, 2.85, 0.25)
  box('casework', -5.58, 0.11, -7.677, 6.33, 2.57, 0.08)
  for (let i = 0; i < 14; i++) box('steel', -5.58, 0.19 + 0.174 * i, -7.629, 6.30, 0.033, 0.031)
  for (const x of [-8.79, -2.37]) box('mark', x, 0.10, -7.61, 0.095, 2.53, 0.05)
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: 9.35, z: -1.9, yaw: INWARD },
      { type: 'highTable', x: 8.4, z: -3.9 },
      { type: 'pingPong', x: 3.2, z: -1.2, yaw: ALONG },
    ],
  }
}

function dallasFortWorth(k) {
  const { box, mat } = k
  const zs = [-6.42, -4.67, -2.92, -1.17]
  const desks = [
    ...stations(-8.51, zs, RIGHT), ...stations(-4.22, zs, LEFT),
    ...consoles([-8.58, -6.88, -5.18, -3.48], 2.38, FRONT),
  ]
  mat(-6.36, -3.80, 2.34, 7.05, 0x607e83)
  // The actual cold aisle is open between inward-facing twin racks, not printed on the floor.
  const [left, right] = [2.17, 4.46]
  const racks = [-2.46, -1.38, -0.30, 0.78, 1.86]
  mat((left + right) / 2, -0.30, 3.10, 5.84, 0x466b74)
  for (const x of [left, right]) {
    const face = x === left ? 1 : -1
    for (const z of racks) {
      box('dark', x, 0, z, 0.76, 2.21, 0.99)
      for (const dz of [-0.45, 0.45]) box('steel', x + face * 0.37, 0.05, z + dz, 0.071, 2.12, 0.05)
      for (let i = 0; i < 6; i++) {
        const y = 0.19 + 0.306 * i
        box('casework', x + face * 0.39, y, z, 0.066, 0.27, 0.84)
        box('dark', x + face * 0.426, y + 0.09, z, 0.014, 0.038, 0.70)
        box('LED', x + face * 0.435, y + 0.105, z + 0.30, 0.013, 0.025, 0.061, 0, i % 3 ? 0x75d4c2 : 0xe5b363, false)
      }
      box('steel', x, 2.21, z, 0.078, 0.21, 0.108)
    }
    box('steel', x, 2.42, -0.30, 0.125, 0.084, 5.56)
    box('mark', x + face * 0.62, 0.018, -0.30, 0.048, 0.007, 5.94, 0, undefined, false)
  }
  for (const z of [-2.89, -0.30, 2.29]) {
    box('steel', (left + right) / 2, 2.42, z, right - left + 0.15, 0.09, 0.19)
    box('LED', (left + right) / 2, 2.39, z, 1.53, 0.033, 0.075, 0, 0x9ac5cf, false)
  }
  // Raised ribbed technical cladding anchors the dispatch area across from the racks.
  for (const x of [-8.12, -6.81, -5.50, -4.19]) {
    box('casework', x, 0.23, -7.78, 1.26, 2.26, 0.25)
    box('dark', x, 0.53, -7.638, 1.12, 1.51, 0.036)
    for (let i = 0; i < 5; i++) box('steel', x, 0.62 + i * 0.22, -7.611, 1.08, 0.042, 0.033)
  }
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: -2.9, z: -1.0, yaw: ALONG },
      { type: 'highTable', x: -0.2, z: -1.0 },
      { type: 'pingPong', x: 6.75, z: -0.4, yaw: ALONG },
    ],
  }
}

function atlanta(k) {
  const { box, cyl, hub, mat, plant } = k
  // Diagonal product-design benches, a rear pin-up bar, and two entry-side review desks.
  const desks = poses([
    [-8.58, -6.14, FRONT - 0.26], [-6.87, -5.69, FRONT - 0.26],
    [-5.16, -5.24, FRONT - 0.26], [-3.45, -4.79, FRONT - 0.26],
    [-7.96, -1.20, BACK - 0.26], [-6.12, -0.71, BACK - 0.26], [-4.28, -0.22, BACK - 0.26],
    [-8.27, -0.01, FRONT - 0.26], [-6.43, 0.48, FRONT - 0.26], [-4.59, 0.97, FRONT - 0.26],
    [-8.15, 4.20, FRONT + 0.12], [-6.35, 4.37, FRONT + 0.12],
  ])
  mat(-6.23, -0.12, 5.80, 4.20, 0xa38486, -0.26)
  // A bowed reception front set off by pinstriped brass and a floating fascia.
  mat(4.89, 3.68, 4.81, 4.18, 0xbb9393)
  const arc = []
  for (let i = 0; i <= 12; i++) {
    const angle = (16 + 148 * i / 12) * Math.PI / 180
    arc.push([4.78 + 1.65 * Math.cos(angle), 3.12 + 1.65 * Math.sin(angle)])
  }
  for (let i = 1; i < arc.length; i++) {
    const a = arc[i - 1], b = arc[i]
    chord(k, 'casework', ...a, ...b, 0.016, 0.91, 0.42)
    chord(k, 'timber', ...a, ...b, 0.926, 0.085, 0.55)
  }
  for (const [x, z] of arc) {
    cyl('casework', x, 0.016, z, 0.42, 0.908)
    cyl('timber', x, 0.926, z, 0.55, 0.084)
  }
  for (let i = 0; i < 27; i++) {
    const angle = (19 + i * 5.45) * Math.PI / 180
    const x = 4.78 + 1.865 * Math.cos(angle)
    const z = 3.12 + 1.865 * Math.sin(angle)
    box('mark', x, 0.08, z, 0.022, 0.79, 0.041, -angle + FRONT)
  }
  for (const [z, x, diameter, h] of [[1.77, 3.25, 0.78, 0.62], [1.78, 6.09, 1.04, 0.83], [2.48, 7.33, 0.88, 0.55]]) {
    cyl('casework', x, 0, z, diameter, h)
    cyl('timber', x, h, z, diameter + 0.045, 0.05)
    cyl('mark', x, 0.07, z, diameter + 0.012, 0.026)
  }
  plant(6.09, 0.88, 1.78, 0.67, hub.mark)
  // Sales-gallery ribbon held by an open colonnade, no new enclosing near wall.
  for (const z of [1.31, 2.97, 4.63, 5.68]) box('accent', 7.29, 0, z, 0.112, 2.79, 0.112)
  box('accent', 7.29, 2.54, 3.50, 0.16, 0.31, 4.53)
  chord(k, 'accent', 7.29, 5.68, 6.36, 5.49, 2.54, 0.31, 0.15)
  chord(k, 'accent', 6.36, 5.49, 5.08, 5.45, 2.54, 0.31, 0.15)
  chord(k, 'accent', 5.08, 5.45, 3.86, 5.54, 2.54, 0.31, 0.15)
  box('accent', 3.86, 0, 5.54, 0.112, 2.63, 0.112)
  box('LED', 7.23, 2.51, 3.50, 0.051, 0.035, 4.31, 0, 0xf7c89a, false)
  return {
    desks,
    commons: [
      { type: 'lounge', x: 1.0, z: -1.5 },
      { type: 'cafe', x: 4.05, z: -2.6 },
      { type: 'coffeeBar', x: 9.35, z: -2.4, yaw: INWARD },
      { type: 'highTable', x: 8.3, z: -0.2 },
      { type: 'pingPong', x: 7.0, z: -3.9 },
      { type: 'view', x: 9.25, z: 0.6 },
    ],
  }
}

function siliconSlopes(k) {
  const { box, board, hub, mat } = k
  // In each triad, the work faces point toward its centre and chairs fan out to the aisle.
  const teams = [[-7.24, 1.44, 0], [-2.73, -2.45, RIGHT], [-2.00, 2.91, FRONT], [2.24, -0.06, RIGHT]]
  const bearings = [0, 115, 228]
  const desks = teams.flatMap(([x, z, start]) => bearings.map((bearing) => {
    const angle = start + bearing * Math.PI / 180
    return { x: x + Math.cos(angle) * 1.18, z: z + Math.sin(angle) * 1.18, yaw: RIGHT - angle }
  }))
  for (const [i, [x, z, yaw]] of teams.entries()) mat(x, z, 3.50, 3.47, i % 2 ? 0xb69f83 : 0x8ba49a, -yaw)

  // Four bent courses of solid timber bleachers, plus a separate presentation apron.
  for (let i = 0; i < 4; i++) {
    const h = 0.23 * (i + 1)
    const z = -4.78 - i * 0.63
    const joins = [[-9.23, z + 0.30], [-8.10, z], [-6.27, z - 0.08], [-5.01, z], [-4.14, z + 0.25]]
    for (let j = 1; j < joins.length; j++) {
      chord(k, 'casework', ...joins[j - 1], ...joins[j], 0, h, 0.60)
      chord(k, 'timber', ...joins[j - 1], ...joins[j], h, 0.043, 0.63)
      if (i > 0 && (j === 2 || j === 3)) {
        const a = joins[j - 1], b = joins[j]
        chord(k, 'fabric', a[0] + 0.11, a[1], b[0] - 0.11, b[1], h + 0.043, 0.055, 0.35, i === 2 ? hub.mark : hub.accent)
      }
    }
  }
  box('casework', -7.08, 0, -3.72, 3.94, 0.12, 0.87)
  box('timber', -7.08, 0.12, -3.72, 3.98, 0.047, 0.88)
  for (const x of [-9.35, -4.02]) box('timber', x, 0, -7.48, 0.13, 2.83, 0.13)
  box('timber', -6.685, 2.70, -7.48, 5.46, 0.17, 0.17)
  box('accent', -6.69, 0.96, -7.68, 5.44, 1.67, 0.15)
  for (let i = 0; i < 12; i++) {
    const x = i < 6 ? -9.06 + i * 0.17 : -5.17 + (i - 6) * 0.17
    box('timber', x, 1.00, -7.57, 0.081, 1.55, 0.09)
  }
  board(-6.69, 1.85, -7.57, 2.67, 1.14, { kind: 'cards', title: 'THE WORKSHOP', subtitle: 'DEMO / REVIEW / DISCUSS' })
  return {
    desks,
    commons: [
      ...frontCommons(),
      { type: 'coffeeBar', x: 9.35, z: -1.6, yaw: INWARD },
      { type: 'highTable', x: 8.4, z: -3.9 },
      { type: 'foosball', x: 5.6, z: -1.35, yaw: ALONG },
      { type: 'view', x: 9.25, z: 0.9 },
    ],
  }
}

const programs = {
  'bay-area': bayArea,
  seattle,
  austin,
  boston,
  dc,
  'los-angeles': losAngeles,
  'research-triangle': researchTriangle,
  'denver-boulder': denverBoulder,
  'dallas-fort-worth': dallasFortWorth,
  atlanta,
  'silicon-slopes': siliconSlopes,
}

// Each program emits its room-scale fixtures into the existing kit and returns live poses.
// Array order is the persistent one-based desk numbering, independent of physical position.
export function buildHubProgram(k, id) {
  if (!Object.hasOwn(programs, id)) throw new RangeError(`No space program for ${id}`)
  return programs[id](k)
}
