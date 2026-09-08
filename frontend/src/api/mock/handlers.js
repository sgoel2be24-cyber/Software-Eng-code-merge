import { load, save, nextId, geocode, haversineKm, minutesFromNow, iso, now } from './db.js'

const LATENCY = Number(import.meta.env.VITE_MOCK_LATENCY ?? 350)
const OFFER_WINDOW_MIN = 15 // see API_CONTRACT.md § 4, open question 1

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class MockError extends Error {
  constructor(code, message, fields) {
    super(message)
    this.payload = { code, message, fields }
  }
}
const fail = (code, message, fields) => { throw new MockError(code, message, fields) }

/**
 * Routes a (method, path) pair to a handler. Mirrors code/API_CONTRACT.md
 * exactly — if you change a shape here, change it there in the same commit.
 */
export async function mockRequest(method, rawPath, body) {
  await sleep(LATENCY)
  const [path, query] = rawPath.split('?')
  const q = new URLSearchParams(query ?? '')
  const db = load()
  const seg = path.split('/').filter(Boolean)

  try {
    const result = route(db, method, seg, q, body)
    save(db)
    return result
  } catch (e) {
    if (e instanceof MockError) {
      const err = new Error(e.payload.message)
      err.code = e.payload.code
      err.fields = e.payload.fields ?? {}
      throw err
    }
    throw e
  }
}

function route(db, method, seg, q, body) {
  const [head, id, sub] = seg

  if (head === 'session') {
    if (method === 'GET' && !id) return db.session
    // Development affordance only. In production the role comes from the auth
    // token and is not settable by the client.
    if (method === 'POST' && id === 'role') {
      if (!['donor', 'recipient', 'admin'].includes(body?.role)) fail('VALIDATION_FAILED', 'Unknown role.')
      db.session.role = body.role
      if (body.recipient_id) {
        findRecipient(db, body.recipient_id)
        db.session.recipient_id = body.recipient_id
      }
      return db.session
    }
  }

  if (head === 'donations') {
    if (method === 'POST' && !id) return createDonation(db, body)
    if (method === 'GET' && !id) return { items: sortByCreated(visibleDonations(db)).map((d) => forViewer(db, d)) }
    if (method === 'GET' && id && !sub) return forViewer(db, withExpiry(db, findDonation(db, id)))
    if (method === 'GET' && sub === 'events') return { items: eventsFor(db, id) }
    if (method === 'POST' && sub === 'transitions') return forViewer(db, doTransition(db, id, body))
  }

  if (head === 'offers') {
    if (method === 'GET' && !id) return listOffers(db, q.get('status') ?? 'PENDING')
    if (method === 'POST' && sub === 'accept') return respondToOffer(db, id, 'ACCEPTED')
    if (method === 'POST' && sub === 'decline') return respondToOffer(db, id, 'DECLINED', body?.reason)
  }

  if (head === 'recipients') {
    if (method === 'POST' && !id) return registerRecipient(db, body)
    if (method === 'GET' && id === 'me') return findRecipient(db, db.session.recipient_id)
    if (method === 'GET' && !id) return { items: db.recipients }
  }

  if (head === 'notifications') {
    if (method === 'GET' && !id) return listNotifications(db)
    if (method === 'POST' && id === 'read-all') { db.notifications.forEach((n) => { n.read_at ??= iso(now()) }); return { unread: 0 } }
    if (method === 'POST' && sub === 'read') {
      const n = db.notifications.find((x) => x.id === id) ?? fail('NOT_FOUND', 'Notification not found.')
      n.read_at = iso(now()); return n
    }
  }

  if (head === 'metrics') {
    if (id === 'summary') return metricsSummary(db)
    if (id === 'ttm') return metricsTtm(db)
  }

  if (head === 'feedback' && id === 'clarity' && method === 'POST') {
    if (!Number.isInteger(body?.score) || body.score < 1 || body.score > 5)
      fail('VALIDATION_FAILED', 'Rating must be a whole number from 1 to 5.', { score: 'must be 1–5' })
    db.feedback.push({ ...body, at: iso(now()) })
    return { ok: true }
  }

  fail('NOT_FOUND', `No mock handler for ${method} /${seg.join('/')}`)
}

/* ---------------------------------------------------------------- donations */

function createDonation(db, b) {
  const fields = {}
  if (!b?.food_description?.trim()) fields.food_description = 'Describe what the food is'
  if (!Number.isInteger(b?.servings) || b.servings < 1) fields.servings = 'Enter a whole number of servings'
  if (b?.servings > 2000) fields.servings = 'That seems too large — contact an administrator'
  if (!b?.pickup_locality?.trim()) fields.pickup_locality = 'Where should it be collected from?'
  if (!b?.expires_at) fields.expires_at = 'Set a collection deadline'
  else if (new Date(b.expires_at) <= now()) fields.expires_at = 'Deadline must be in the future'
  if (Object.keys(fields).length) fail('VALIDATION_FAILED', 'Please fix the highlighted fields.', fields)

  const [lat, lng] = geocode(b.pickup_locality)
  const d = {
    id: nextId('dn'),
    donor: { id: db.session.id, name: db.session.name, phone: null },
    food_type: b.food_type ?? 'VEG',
    food_description: b.food_description.trim(),
    servings: b.servings,
    expires_at: b.expires_at,
    pickup_locality: b.pickup_locality.trim(),
    pickup_lat: lat, pickup_lng: lng,
    status: 'POSTED', match_state: 'UNMATCHED',
    created_at: iso(now()),
    photo_url: null, notes: b.notes?.trim() || null,
    current_offer: null, pickup_code: null, matched_recipient_id: null,
  }
  db.donations.push(d)
  addEvent(db, d.id, null, 'POSTED', 'Listing created')
  runMatcher(db, d)
  return d
}

/**
 * UI-only stand-in for the Python matching service.
 *
 * Hard-constraint filter, then a weighted score over four normalised
 * components — the same four the proposal names. This exists so the offer inbox
 * has something to show; the real scoring, weight tuning and the Hungarian
 * upgrade are Person B's, in code/matching-service. Do not port this.
 */
function runMatcher(db, d) {
  const eligible = db.recipients.filter((r) => {
    if (r.verification_status !== 'APPROVED') return false
    if (!r.accepts_food_types.includes(d.food_type)) return false
    if (r.daily_capacity_servings - r.servings_used_today < d.servings) return false
    const km = haversineKm([d.pickup_lat, d.pickup_lng], geocode(r.locality))
    return km <= r.service_radius_km
  })

  if (!eligible.length) {
    d.match_state = 'WAITLISTED'
    addEvent(db, d.id, 'POSTED', 'POSTED', 'No eligible recipient — waitlisted')
    return
  }

  const minutesLeft = (new Date(d.expires_at) - now()) / 60000
  const scored = eligible.map((r) => {
    const km = haversineKm([d.pickup_lat, d.pickup_lng], geocode(r.locality))
    const components = {
      proximity: round(1 - Math.min(km / r.service_radius_km, 1)),
      urgency: round(1 - Math.min(minutesLeft / 240, 1)),
      capacity_fit: round(Math.min(d.servings / Math.max(r.daily_capacity_servings - r.servings_used_today, 1), 1)),
      fairness: round(r.trust_score),
    }
    const score = round(
      0.4 * components.proximity + 0.25 * components.urgency +
      0.2 * components.capacity_fit + 0.15 * components.fairness
    )
    return { r, km: round(km, 2), components, score }
  }).sort((a, b) => b.score - a.score)

  const best = scored[0]
  const offer = {
    id: nextId('of'), donation_id: d.id, recipient_id: best.r.id,
    rank: 1, score: best.score, score_components: best.components,
    distance_km: best.km, offered_at: iso(now()),
    responds_by: minutesFromNow(OFFER_WINDOW_MIN), response: 'PENDING',
  }
  db.offers.push(offer)
  d.status = 'MATCHED'
  d.match_state = 'OFFERED'
  d.current_offer = { recipient_name: best.r.org_name, expires_at: offer.responds_by }
  addEvent(db, d.id, 'POSTED', 'MATCHED', `Offered to ${best.r.org_name}`)
  notify(db, 'OFFER_RECEIVED', `New offer: ${d.servings} servings`,
    `${best.km} km away · collect before ${timeOnly(d.expires_at)}`, d.id)
}

const TRANSITIONS = {
  POSTED: ['MATCHED', 'EXPIRED'],
  MATCHED: ['ACCEPTED', 'POSTED', 'EXPIRED'],
  ACCEPTED: ['PICKED_UP', 'EXPIRED'],
  PICKED_UP: ['COMPLETED'],
  COMPLETED: [], EXPIRED: [],
}

/**
 * Who may perform each transition.
 *
 * The handover is two-sided by design: the donor confirms the food left (they
 * verify the collector's code) and the recipient confirms it arrived. Letting
 * either party drive both ends would make the pickup code decorative, so this
 * is enforced on the server rather than by hiding a button.
 */
const TRANSITION_ACTOR = { PICKED_UP: 'donor', COMPLETED: 'recipient' }

function authorizeTransition(db, d, to) {
  const { role, id: userId, recipient_id } = db.session
  if (role === 'admin') return

  const isDonor = d.donor.id === userId
  const isMatched = d.matched_recipient_id && d.matched_recipient_id === recipient_id
  if (!(role === 'donor' && isDonor) && !(role === 'recipient' && isMatched))
    fail('FORBIDDEN', 'This donation does not belong to you.')

  const required = TRANSITION_ACTOR[to]
  if (required && role !== required) {
    fail('FORBIDDEN', required === 'donor'
      ? 'Only the donor can confirm the handover.'
      : 'Only the collecting organisation can confirm receipt.')
  }
}

function doTransition(db, id, b) {
  const d = findDonation(db, id)
  const to = b?.to
  if (!TRANSITIONS[d.status]?.includes(to))
    fail('INVALID_TRANSITION', `A donation that is ${label(d.status)} cannot move to ${label(to)}.`)
  authorizeTransition(db, d, to)

  if (to === 'PICKED_UP') {
    if (!b?.pickup_code) fail('VALIDATION_FAILED', 'Enter the pickup code.', { pickup_code: 'required' })
    if (b.pickup_code.trim().toUpperCase() !== d.pickup_code)
      fail('VALIDATION_FAILED', 'That pickup code does not match.', { pickup_code: 'incorrect code' })
  }

  const from = d.status
  d.status = to
  addEvent(db, d.id, from, to, transitionNote(to))

  if (to === 'PICKED_UP') notify(db, 'PICKUP_CONFIRMED', 'Handover confirmed', `${d.servings} servings collected.`, d.id)
  if (to === 'COMPLETED') { d.completed_at = iso(now()); notify(db, 'DONATION_COMPLETED', 'Pickup completed', `${d.servings} servings redistributed.`, d.id) }
  return d
}

const transitionNote = (to) => ({
  ACCEPTED: 'Accepted by recipient', PICKED_UP: 'Pickup code verified',
  COMPLETED: 'Receipt confirmed', EXPIRED: 'Deadline passed with no accepted offer',
  POSTED: 'Returned to pool for re-match',
}[to] ?? null)

/**
 * The mock is defensive about a donation whose deadline has passed but whose
 * status has not caught up. In the real system the server owns this — see
 * API_CONTRACT.md § 4, open question 3.
 */
function withExpiry(db, d) {
  if (['COMPLETED', 'EXPIRED', 'PICKED_UP'].includes(d.status)) return d
  if (new Date(d.expires_at) > now()) return d
  const from = d.status
  d.status = 'EXPIRED'
  addEvent(db, d.id, from, 'EXPIRED', transitionNote('EXPIRED'))
  notify(db, 'DONATION_EXPIRED', 'Donation expired uncollected', `${d.servings} servings were not collected in time.`, d.id)
  return d
}

/* ------------------------------------------------------------------- offers */

/**
 * An organisation sees only the offers made to it. Without this filter a
 * recipient can see — and answer — offers directed at a different organisation.
 * The server is the only place this can be enforced.
 */
function listOffers(db, status) {
  const { role, recipient_id } = db.session
  const items = db.offers
    .filter((o) => (role === 'admin' ? true : o.recipient_id === recipient_id))
    .filter((o) => (status === 'ALL' ? true : o.response === status))
    .map((o) => ({ ...o, donation: db.donations.find((d) => d.id === o.donation_id) }))
    .filter((o) => o.donation)
    .sort((a, b) => new Date(b.offered_at) - new Date(a.offered_at))
  return { items }
}

function respondToOffer(db, id, response, reason) {
  const offer = db.offers.find((o) => o.id === id) ?? fail('NOT_FOUND', 'Offer not found.')
  if (db.session.role !== 'admin' && offer.recipient_id !== db.session.recipient_id)
    fail('FORBIDDEN', 'This offer was made to a different organisation.')
  if (offer.response !== 'PENDING') fail('INVALID_TRANSITION', 'You have already responded to this offer.')
  if (new Date(offer.responds_by) < now()) { offer.response = 'TIMEOUT'; fail('OFFER_EXPIRED', 'This offer timed out and has been passed on.') }

  const d = findDonation(db, offer.donation_id)
  offer.response = response
  offer.responded_at = iso(now())
  offer.decline_reason = reason ?? null

  if (response === 'ACCEPTED') {
    const r = findRecipient(db, offer.recipient_id)
    d.status = 'ACCEPTED'; d.match_state = 'ASSIGNED'
    d.matched_recipient_id = r.id
    d.pickup_code = randomCode()
    d.donor.phone = '+91 98555 40404' // contact revealed only after a confirmed match
    d.current_offer = null
    r.servings_used_today += d.servings
    addEvent(db, d.id, 'MATCHED', 'ACCEPTED', `Accepted by ${r.org_name}`)
    notify(db, 'OFFER_ACCEPTED', 'Your donation was accepted', `${r.org_name} will collect ${d.servings} servings.`, d.id)
  } else {
    d.status = 'POSTED'; d.match_state = 'UNMATCHED'; d.current_offer = null
    addEvent(db, d.id, 'MATCHED', 'POSTED', 'Declined — returned to pool for re-match')
    notify(db, 'OFFER_DECLINED', 'Offer declined', 'Looking for the next best recipient.', d.id)
    runMatcher(db, d)
  }
  return { offer, donation: d }
}

/* --------------------------------------------------------------- recipients */

function registerRecipient(db, b) {
  const fields = {}
  if (!b?.org_name?.trim()) fields.org_name = 'Organisation name is required'
  if (!b?.locality?.trim()) fields.locality = 'Service locality is required'
  if (!Number.isInteger(b?.daily_capacity_servings) || b.daily_capacity_servings < 1)
    fields.daily_capacity_servings = 'Enter a whole number of servings'
  if (!(b?.service_radius_km > 0)) fields.service_radius_km = 'Enter a radius in km'
  if (!b?.accepts_food_types?.length) fields.accepts_food_types = 'Select at least one food type'
  if (Object.keys(fields).length) fail('VALIDATION_FAILED', 'Please fix the highlighted fields.', fields)

  const r = {
    id: nextId('rc'), org_name: b.org_name.trim(), contact_name: b.contact_name?.trim() || null,
    phone: b.phone?.trim() || null, locality: b.locality.trim(),
    service_radius_km: Number(b.service_radius_km),
    daily_capacity_servings: b.daily_capacity_servings,
    accepts_food_types: b.accepts_food_types,
    has_refrigeration: !!b.has_refrigeration,
    verification_status: 'PENDING', trust_score: 0.5, servings_used_today: 0,
  }
  db.recipients.push(r)
  notify(db, 'VERIFICATION_UPDATED', 'Registration received',
    'An administrator will review your documents before you can receive offers.', null)
  return r
}

/* ------------------------------------------------------------ notifications */

function listNotifications(db) {
  const items = [...db.notifications].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  return { items, unread: items.filter((n) => !n.read_at).length }
}

function notify(db, type, title, body, donation_id) {
  db.notifications.push({ id: nextId('nt'), type, title, body, donation_id, created_at: iso(now()), read_at: null })
}

/* ------------------------------------------------------------------ metrics */

function metricsSummary(db) {
  const ds = db.donations
  const completed = ds.filter((d) => d.status === 'COMPLETED')
  const expired = ds.filter((d) => d.status === 'EXPIRED')
  const ttms = ds.map((d) => ttmMinutes(db, d)).filter((v) => v != null)
  const answered = db.offers.filter((o) => ['ACCEPTED', 'DECLINED'].includes(o.response))
  const scores = db.feedback.map((f) => f.score)

  return {
    servings_redistributed: completed.reduce((s, d) => s + d.servings, 0),
    donations_total: ds.length,
    donations_completed: completed.length,
    donations_expired: expired.length,
    rescue_rate: ds.length ? round(completed.length / ds.length, 3) : 0,
    median_ttm_minutes: median(ttms),
    offer_acceptance_rate: answered.length
      ? round(answered.filter((o) => o.response === 'ACCEPTED').length / answered.length, 3) : null,
    mean_distance_km: db.offers.length
      ? round(db.offers.reduce((s, o) => s + o.distance_km, 0) / db.offers.length, 2) : null,
    clarity_score_mean: scores.length ? round(scores.reduce((a, b) => a + b, 0) / scores.length, 2) : null,
  }
}

/** Time-to-match: donation created_at -> the MATCHED->ACCEPTED event. */
function ttmMinutes(db, d) {
  const accepted = eventsFor(db, d.id).find((e) => e.to_status === 'ACCEPTED')
  if (!accepted) return null
  return round((new Date(accepted.at) - new Date(d.created_at)) / 60000, 1)
}

function metricsTtm(db) {
  const buckets = new Map()
  for (const d of db.donations) {
    const v = ttmMinutes(db, d)
    if (v == null) continue
    const key = d.created_at.slice(0, 10)
    buckets.set(key, [...(buckets.get(key) ?? []), v])
  }
  const items = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, vs]) => ({ bucket, median_ttm_minutes: median(vs), n: vs.length }))
  return { items }
}

/* ------------------------------------------------------------------- helpers */

/**
 * Which donations the caller is allowed to see. The contract says GET
 * /api/donations is "scoped to caller"; this is that rule.
 */
function visibleDonations(db) {
  const { role, id, recipient_id } = db.session
  if (role === 'admin') return db.donations
  if (role === 'recipient') return db.donations.filter((d) => d.matched_recipient_id === recipient_id)
  return db.donations.filter((d) => d.donor.id === id)
}

/**
 * Redacts fields the caller must not receive.
 *
 * The pickup code is held by the collecting organisation and read out at the
 * handover; the donor types it in to verify. Sending the code to the donor as
 * well would make that verification meaningless, so the donor never receives
 * it. The server is the only place this can be enforced.
 */
function forViewer(db, d) {
  const { role, recipient_id } = db.session
  if (role === 'admin') return d
  if (role === 'recipient' && d.matched_recipient_id === recipient_id) return d
  return { ...d, pickup_code: null }
}

const findDonation = (db, id) => db.donations.find((d) => d.id === id) ?? fail('NOT_FOUND', 'Donation not found.')
const findRecipient = (db, id) => db.recipients.find((r) => r.id === id) ?? fail('NOT_FOUND', 'Recipient not found.')
const sortByCreated = (xs) => [...xs].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
const eventsFor = (db, id) => db.events.filter((e) => e.donation_id === id).sort((a, b) => new Date(a.at) - new Date(b.at))
const round = (n, p = 4) => Number(n.toFixed(p))
const timeOnly = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const label = (s) => String(s ?? '').toLowerCase().replace('_', ' ')
const randomCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('')

function addEvent(db, donation_id, from_status, to_status, note) {
  db.events.push({ id: nextId('ev'), donation_id, from_status, to_status, at: iso(now()), actor: 'system', note })
}

function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2)
  return round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2, 1)
}
