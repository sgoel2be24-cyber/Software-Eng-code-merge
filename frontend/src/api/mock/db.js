/**
 * In-memory database for the mock API, persisted to localStorage so a page
 * reload does not wipe a demo half-way through.
 *
 * This exists purely so the frontend can be built, demoed and usability-tested
 * before the Express API and the Python matcher are ready. It is NOT a spec for
 * how the real backend should store anything — see code/API_CONTRACT.md for the
 * boundary that actually matters.
 */

const KEY = 'fb.mockdb.v1'

const now = () => new Date()
const iso = (d) => new Date(d).toISOString()
const minutesFromNow = (m) => iso(now().getTime() + m * 60000)
const minutesAgo = (m) => iso(now().getTime() - m * 60000)

/**
 * Opaque ids.
 *
 * A plain in-memory counter is not enough: it resets to its initial value on
 * every page reload while the database survives in localStorage, so the ids
 * handed out after a reload collide with ids already in use — and a lookup then
 * silently returns the wrong record. Seeding from the clock keeps ids unique
 * across reloads; the random suffix covers two calls inside the same
 * millisecond. Ids stay opaque, which the contract requires.
 */
let seq = 0
export const nextId = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`

// Patiala-area localities with pre-resolved coordinates. The real system
// geocodes server-side and caches results (proposal § Scalability); the mock
// just looks the string up here and falls back to the campus centroid.
export const GEO = {
  'thapar institute, patiala': [30.3548, 76.3626],
  'model town, patiala': [30.3398, 76.3869],
  'urban estate, patiala': [30.3221, 76.4009],
  'leela bhawan, patiala': [30.3345, 76.3924],
  'tripuri, patiala': [30.3122, 76.4041],
  'rajpura': [30.4841, 76.5943],
}
export const geocode = (s) => GEO[String(s).trim().toLowerCase()] ?? [30.3548, 76.3626]

export function haversineKm([lat1, lon1], [lat2, lon2]) {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function seed() {
  const recipients = [
    {
      id: 'rc_1', org_name: 'Seva Sadan Shelter', contact_name: 'R. Kaur',
      phone: '+91 98555 10101', locality: 'Model Town, Patiala',
      service_radius_km: 8, daily_capacity_servings: 120,
      accepts_food_types: ['VEG', 'CONTAINS_DAIRY'], has_refrigeration: false,
      verification_status: 'APPROVED', trust_score: 0.92, servings_used_today: 40,
    },
    {
      id: 'rc_2', org_name: 'Aasra Community Kitchen', contact_name: 'M. Singh',
      phone: '+91 98555 20202', locality: 'Urban Estate, Patiala',
      service_radius_km: 12, daily_capacity_servings: 200,
      accepts_food_types: ['VEG', 'NON_VEG', 'CONTAINS_EGG', 'CONTAINS_DAIRY'],
      has_refrigeration: true, verification_status: 'APPROVED', trust_score: 0.87,
      servings_used_today: 150,
    },
    {
      id: 'rc_3', org_name: 'Nanhi Chhaan Home', contact_name: 'P. Sharma',
      phone: '+91 98555 30303', locality: 'Tripuri, Patiala',
      service_radius_km: 5, daily_capacity_servings: 60,
      accepts_food_types: ['VEG'], has_refrigeration: false,
      verification_status: 'PENDING', trust_score: 0.5, servings_used_today: 0,
    },
  ]

  const donations = [
    mkDonation({
      id: 'dn_1', donor_name: 'Hostel J Mess', food_type: 'VEG',
      food_description: 'Rice, dal, mixed vegetable curry', servings: 60,
      locality: 'Thapar Institute, Patiala', createdMinAgo: 95, expiresInMin: -30,
      status: 'COMPLETED',
    }),
    mkDonation({
      id: 'dn_2', donor_name: 'Cafe Coffee Day, Leela Bhawan', food_type: 'CONTAINS_DAIRY',
      food_description: 'Sandwiches and pastries', servings: 25,
      locality: 'Leela Bhawan, Patiala', createdMinAgo: 240, expiresInMin: -60,
      status: 'EXPIRED',
    }),
    mkDonation({
      id: 'dn_3', donor_name: 'Hostel J Mess', food_type: 'VEG',
      food_description: 'Chhole, rice, salad', servings: 80,
      locality: 'Thapar Institute, Patiala', createdMinAgo: 8, expiresInMin: 180,
      status: 'POSTED',
    }),
  ]

  const events = seedEvents(donations)
  const history = buildHistory()
  donations.push(...history.donations)
  events.push(...history.events)

  return {
    session: { id: 'u_1', name: 'Hardik Pajiala', role: 'donor', recipient_id: 'rc_1' },
    recipients, donations, events,
    offers: history.offers,
    notifications: [
      {
        id: 'nt_1', type: 'DONATION_COMPLETED', title: 'Pickup completed',
        body: '60 servings collected by Seva Sadan Shelter.',
        donation_id: 'dn_1', created_at: minutesAgo(52), read_at: null,
      },
      {
        id: 'nt_2', type: 'DONATION_EXPIRED', title: 'Donation expired uncollected',
        body: '25 servings from Leela Bhawan were not collected in time.',
        donation_id: 'dn_2', created_at: minutesAgo(60), read_at: null,
      },
    ],
    feedback: [{ donation_id: 'dn_1', role: 'donor', score: 4 }, ...history.feedback],
  }
}

/**
 * Three weeks of completed donations so the impact dashboard has a shape to
 * draw on first load. Deterministic (seeded PRNG) so a screenshot taken today
 * matches one taken tomorrow — which matters when the same chart goes into the
 * report. Demo fixture only; the pilot replaces this with real timestamps.
 */
function buildHistory() {
  let s = 20260901
  const rand = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
  const pick = (xs) => xs[Math.floor(rand() * xs.length)]

  const donations = [], events = [], offers = [], feedback = []
  let n = 0
  const DAY = 86400000

  const MENUS = [
    ['VEG', 'Rice, dal and vegetable curry'], ['VEG', 'Chhole bhature, salad'],
    ['VEG', 'Rajma chawal'], ['CONTAINS_DAIRY', 'Paneer curry and rotis'],
    ['CONTAINS_DAIRY', 'Sandwiches and pastries'], ['VEG', 'Poha and tea'],
  ]
  const DONORS = ['Hostel J Mess', 'Hostel H Mess', 'Cosmo Canteen', 'Cafe Coffee Day, Leela Bhawan', 'Anand Caterers']
  const PLACES = ['Thapar Institute, Patiala', 'Leela Bhawan, Patiala', 'Model Town, Patiala', 'Urban Estate, Patiala']

  for (let day = 21; day >= 1; day--) {
    const perDay = 1 + Math.floor(rand() * 3)
    for (let k = 0; k < perDay; k++) {
      const [food_type, food_description] = pick(MENUS)
      const locality = pick(PLACES)
      const [lat, lng] = geocode(locality)
      const created = new Date(Date.now() - day * DAY + (10 + Math.floor(rand() * 8)) * 3600000)
      const servings = 20 + Math.floor(rand() * 90)

      // ~15% of donations are never collected — the rescue rate has to be
      // believable, and a dashboard that only ever shows success is useless.
      const rescued = rand() > 0.15
      const id = `dn_h${++n}`

      // TTM trends downward across the window: the scoring weights were tuned
      // mid-pilot, which is exactly the story the primary metric should tell.
      const drift = (day / 21) * 14
      const ttm = Math.max(4, Math.round(8 + drift + rand() * 10))

      const at = (mins) => new Date(created.getTime() + mins * 60000).toISOString()
      events.push({ id: `ev_h${n}_0`, donation_id: id, from_status: null, to_status: 'POSTED', at: created.toISOString(), actor: 'system', note: 'Listing created' })

      if (rescued) {
        events.push({ id: `ev_h${n}_1`, donation_id: id, from_status: 'POSTED', to_status: 'MATCHED', at: at(2), actor: 'system', note: 'Offered' })
        events.push({ id: `ev_h${n}_2`, donation_id: id, from_status: 'MATCHED', to_status: 'ACCEPTED', at: at(ttm), actor: 'system', note: 'Accepted' })
        events.push({ id: `ev_h${n}_3`, donation_id: id, from_status: 'ACCEPTED', to_status: 'PICKED_UP', at: at(ttm + 35), actor: 'system', note: 'Pickup code verified' })
        events.push({ id: `ev_h${n}_4`, donation_id: id, from_status: 'PICKED_UP', to_status: 'COMPLETED', at: at(ttm + 42), actor: 'system', note: 'Receipt confirmed' })
      } else {
        events.push({ id: `ev_h${n}_1`, donation_id: id, from_status: 'POSTED', to_status: 'EXPIRED', at: at(210), actor: 'system', note: 'Deadline passed with no accepted offer' })
      }

      donations.push({
        id, donor: { id: 'u_1', name: pick(DONORS), phone: rescued ? '+91 98555 40404' : null },
        food_type, food_description, servings,
        expires_at: at(210), pickup_locality: locality, pickup_lat: lat, pickup_lng: lng,
        status: rescued ? 'COMPLETED' : 'EXPIRED',
        match_state: rescued ? 'ASSIGNED' : 'UNMATCHED',
        created_at: created.toISOString(), photo_url: null, notes: null,
        current_offer: null, pickup_code: rescued ? 'K4T9QX' : null,
        matched_recipient_id: rescued ? 'rc_1' : null,
      })

      offers.push({
        id: `of_h${n}`, donation_id: id, recipient_id: 'rc_1', rand: undefined,
        rank: 1, score: Number((0.6 + rand() * 0.3).toFixed(4)),
        score_components: { proximity: 0.8, urgency: 0.6, capacity_fit: 0.7, fairness: 0.9 },
        distance_km: Number((1 + rand() * 7).toFixed(2)),
        offered_at: at(2), responds_by: at(17),
        response: rescued ? 'ACCEPTED' : 'TIMEOUT',
        responded_at: rescued ? at(ttm) : null,
      })

      if (rescued && rand() > 0.6) feedback.push({ donation_id: id, role: 'donor', score: 3 + Math.floor(rand() * 3) })
    }
  }
  return { donations, events, offers, feedback }
}

function mkDonation({ id, donor_name, food_type, food_description, servings, locality, createdMinAgo, expiresInMin, status }) {
  const [lat, lng] = geocode(locality)
  const accepted = ['ACCEPTED', 'PICKED_UP', 'COMPLETED'].includes(status)
  return {
    id, donor: { id: 'u_1', name: donor_name, phone: accepted ? '+91 98555 40404' : null },
    food_type, food_description, servings,
    expires_at: minutesFromNow(expiresInMin),
    pickup_locality: locality, pickup_lat: lat, pickup_lng: lng,
    status, match_state: status === 'POSTED' ? 'UNMATCHED' : 'ASSIGNED',
    created_at: minutesAgo(createdMinAgo),
    photo_url: null, notes: null,
    current_offer: null,
    pickup_code: accepted ? 'K4T9QX' : null,
    matched_recipient_id: accepted || status === 'COMPLETED' ? 'rc_1' : null,
  }
}

function seedEvents(donations) {
  const ev = []
  let n = 0
  const push = (donation_id, from_status, to_status, at, note) =>
    ev.push({ id: `ev_${++n}`, donation_id, from_status, to_status, at, actor: 'system', note })

  const d1 = donations[0]
  push('dn_1', null, 'POSTED', d1.created_at, 'Listing created')
  push('dn_1', 'POSTED', 'MATCHED', minutesAgo(93), 'Offered to Seva Sadan Shelter')
  push('dn_1', 'MATCHED', 'ACCEPTED', minutesAgo(81), 'Accepted by Seva Sadan Shelter')
  push('dn_1', 'ACCEPTED', 'PICKED_UP', minutesAgo(58), 'Pickup code verified')
  push('dn_1', 'PICKED_UP', 'COMPLETED', minutesAgo(52), 'Receipt confirmed')

  const d2 = donations[1]
  push('dn_2', null, 'POSTED', d2.created_at, 'Listing created')
  push('dn_2', 'POSTED', 'EXPIRED', minutesAgo(60), 'Deadline passed with no accepted offer')

  const d3 = donations[2]
  push('dn_3', null, 'POSTED', d3.created_at, 'Listing created')
  return ev
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* private mode / storage blocked — fall through to a fresh seed */ }
  const fresh = seed()
  save(fresh)
  return fresh
}

export function save(db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db))
  } catch { /* non-fatal: the demo just won't survive a reload */ }
}

export function reset() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  return load()
}

export { iso, minutesFromNow, minutesAgo, now }
