// One catalog for the office picker, the location label and the scene asset keys.
// `knownFor` completes "<hub> is known for …".
export const DEFAULT_HUB = 'new-york'

export const HUBS = [
  ['bay-area', 'Bay Area', 'California', 'AI, startups, venture capital, software and semiconductors'],
  ['seattle', 'Seattle', 'Washington', 'cloud computing, AI, enterprise software and e-commerce'],
  [DEFAULT_HUB, 'New York', 'New York', 'fintech, enterprise software, advertising technology and AI'],
  ['austin', 'Austin', 'Texas', 'software, semiconductors and startups'],
  ['boston', 'Boston', 'Massachusetts', 'biotech, robotics, AI and university research'],
  ['dc', 'Washington, D.C.', 'D.C. and Virginia', 'cybersecurity, civic technology and cloud infrastructure'],
  ['los-angeles', 'Los Angeles', 'California', 'games, entertainment technology and aerospace'],
  ['research-triangle', 'Research Triangle', 'North Carolina', 'enterprise software, biotech and university research'],
  ['denver-boulder', 'Denver / Boulder', 'Colorado', 'software, aerospace and startups'],
  ['dallas-fort-worth', 'Dallas–Fort Worth', 'Texas', 'enterprise IT, telecommunications and data centers'],
  ['atlanta', 'Atlanta', 'Georgia', 'payments, fintech and cybersecurity'],
  ['silicon-slopes', 'Silicon Slopes', 'Utah', 'SaaS, business software and startups'],
].map(([id, shortName, region, knownFor]) => ({
  id, shortName, region, knownFor,
  skyline: id === DEFAULT_HUB ? null : `./assets/cities/${id}.svg`,
}))

export const hubById = (id) => HUBS.find((hub) => hub.id === id)
