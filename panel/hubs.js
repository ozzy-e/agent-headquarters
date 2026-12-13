// One catalog for the office picker, the location label and the scene asset keys.
// `knownFor` completes "<hub> is known for …"; `timeZone` drives the local time-of-day lighting;
// `weather` picks the effect on the windows; `tree` is where the optional Christmas tree stands
// ([x, z] in metres): clear of furniture and at least a metre from every walking route between the
// entrance, the desks and the hangouts.
export const DEFAULT_HUB = 'new-york'

const WEATHER = {
  seattle: 'rain',
  boston: 'snow',
  'denver-boulder': 'snow',
  'silicon-slopes': 'snow',
  austin: 'sun',
  'los-angeles': 'sun',
}

// Cinematic palette per hub: sun and sky tint the 3D room, warm is the dawn/dusk colour, ink
// tints the HTML sky behind the skyline. Keep these subtle: state colours must stay readable.
const GRADES = {
  'bay-area': { sun: 0xfff0d4, sky: 0xd9eee2, ground: 0x85978b, warm: 0xffd28f, ink: '#1f6f68' },
  seattle: { sun: 0xeaf4ff, sky: 0xcadce9, ground: 0x6e849c, warm: 0xffc9a1, ink: '#2d6275' },
  [DEFAULT_HUB]: { sun: 0xfff2df, sky: 0xe2e8ee, ground: 0x8a8179, warm: 0xffb96e, ink: '#334155' },
  austin: { sun: 0xffe6c2, sky: 0xf1dfcb, ground: 0x9a6d51, warm: 0xff9d5c, ink: '#a24b2d' },
  boston: { sun: 0xf5f7f7, sky: 0xdee6e6, ground: 0x868e90, warm: 0xffc6a3, ink: '#7b4740' },
  dc: { sun: 0xf2f1e9, sky: 0xd9ded5, ground: 0x797d72, warm: 0xefbd83, ink: '#314958' },
  'los-angeles': { sun: 0xffe6f3, sky: 0xdfd3e7, ground: 0x745f79, warm: 0xff9ec7, ink: '#5d477d' },
  'research-triangle': { sun: 0xf0f7e9, sky: 0xdce9d8, ground: 0x7d8f75, warm: 0xf3d089, ink: '#597c51' },
  'denver-boulder': { sun: 0xfff1de, sky: 0xd9e5e4, ground: 0x7f8e8c, warm: 0xf7ae68, ink: '#4a6c6e' },
  'dallas-fort-worth': { sun: 0xe9f5ff, sky: 0xd6e2e9, ground: 0x71838f, warm: 0xffcd8a, ink: '#2e6573' },
  atlanta: { sun: 0xfbeaea, sky: 0xe6d9d9, ground: 0x8c7175, warm: 0xffa978, ink: '#824b69' },
  'silicon-slopes': { sun: 0xf3f6ea, sky: 0xdee8dd, ground: 0x7c897f, warm: 0xf6c36e, ink: '#3e7571' },
}

export const HUBS = [
  ['bay-area', 'Bay Area', 'California', 'AI, startups, venture capital, software and semiconductors', 'America/Los_Angeles', [3.5, -6.6]],
  ['seattle', 'Seattle', 'Washington', 'cloud computing, AI, enterprise software and e-commerce', 'America/Los_Angeles', [3.2, -6.4]],
  [DEFAULT_HUB, 'New York', 'New York', 'fintech, enterprise software, advertising technology and AI', 'America/New_York', [2.15, 1.6]],
  ['austin', 'Austin', 'Texas', 'software, semiconductors and startups', 'America/Chicago', [-3.8, -6.4]],
  ['boston', 'Boston', 'Massachusetts', 'biotech, robotics, AI and university research', 'America/New_York', [-9.05, 4.2]],
  ['dc', 'Washington, D.C.', 'D.C. and Virginia', 'cybersecurity, civic technology and cloud infrastructure', 'America/New_York', [3.5, -6.6]],
  ['los-angeles', 'Los Angeles', 'California', 'games, entertainment technology and aerospace', 'America/Los_Angeles', [3.2, -6.4]],
  ['research-triangle', 'Research Triangle', 'North Carolina', 'enterprise software, biotech and university research', 'America/New_York', [3.2, -6.4]],
  ['denver-boulder', 'Denver / Boulder', 'Colorado', 'software, aerospace and startups', 'America/Denver', [3.2, -6.4]],
  ['dallas-fort-worth', 'Dallas–Fort Worth', 'Texas', 'enterprise IT, telecommunications and data centers', 'America/Chicago', [3.2, -6.4]],
  ['atlanta', 'Atlanta', 'Georgia', 'payments, fintech and cybersecurity', 'America/New_York', [3.2, -6.4]],
  ['silicon-slopes', 'Silicon Slopes', 'Utah', 'SaaS, business software and startups', 'America/Denver', [-9.05, -2.8]],
].map(([id, shortName, region, knownFor, timeZone, tree]) => ({
  id, shortName, region, knownFor, timeZone, tree,
  weather: WEATHER[id] ?? 'clear',
  grade: GRADES[id] ?? GRADES[DEFAULT_HUB],
  skyline: `./assets/cities/${id}.svg`,
  // New York's floor is built and lit in Blender (office/room.gltf); the others are built live.
  baked: id === DEFAULT_HUB,
}))

export const hubById = (id) => HUBS.find((hub) => hub.id === id)
