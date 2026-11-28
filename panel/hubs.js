// One catalog for the office picker, the location label and the scene asset keys.
// `knownFor` completes "<hub> is known for …"; `timeZone` drives the local time-of-day lighting.
export const DEFAULT_HUB = 'new-york'

export const HUBS = [
  ['bay-area', 'Bay Area', 'California', 'AI, startups, venture capital, software and semiconductors', 'America/Los_Angeles'],
  ['seattle', 'Seattle', 'Washington', 'cloud computing, AI, enterprise software and e-commerce', 'America/Los_Angeles'],
  [DEFAULT_HUB, 'New York', 'New York', 'fintech, enterprise software, advertising technology and AI', 'America/New_York'],
  ['austin', 'Austin', 'Texas', 'software, semiconductors and startups', 'America/Chicago'],
  ['boston', 'Boston', 'Massachusetts', 'biotech, robotics, AI and university research', 'America/New_York'],
  ['dc', 'Washington, D.C.', 'D.C. and Virginia', 'cybersecurity, civic technology and cloud infrastructure', 'America/New_York'],
  ['los-angeles', 'Los Angeles', 'California', 'games, entertainment technology and aerospace', 'America/Los_Angeles'],
  ['research-triangle', 'Research Triangle', 'North Carolina', 'enterprise software, biotech and university research', 'America/New_York'],
  ['denver-boulder', 'Denver / Boulder', 'Colorado', 'software, aerospace and startups', 'America/Denver'],
  ['dallas-fort-worth', 'Dallas–Fort Worth', 'Texas', 'enterprise IT, telecommunications and data centers', 'America/Chicago'],
  ['atlanta', 'Atlanta', 'Georgia', 'payments, fintech and cybersecurity', 'America/New_York'],
  ['silicon-slopes', 'Silicon Slopes', 'Utah', 'SaaS, business software and startups', 'America/Denver'],
].map(([id, shortName, region, knownFor, timeZone]) => ({
  id, shortName, region, knownFor, timeZone,
  skyline: `./assets/cities/${id}.svg`,
  // New York's floor is built and lit in Blender (office/room.glb); the others are built live.
  baked: id === DEFAULT_HUB,
}))

export const hubById = (id) => HUBS.find((hub) => hub.id === id)
