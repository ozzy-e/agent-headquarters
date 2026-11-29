// One catalog for the office picker, the location label and the scene asset keys.
// `knownFor` completes "<hub> is known for …"; `timeZone` drives the local time-of-day lighting;
// `tree` is where the optional Christmas tree stands ([x, z] in metres): clear of furniture and at
// least a metre from every walking route between the entrance, the desks and the hangouts.
export const DEFAULT_HUB = 'new-york'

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
  skyline: `./assets/cities/${id}.svg`,
  // New York's floor is built and lit in Blender (office/room.gltf); the others are built live.
  baked: id === DEFAULT_HUB,
}))

export const hubById = (id) => HUBS.find((hub) => hub.id === id)
