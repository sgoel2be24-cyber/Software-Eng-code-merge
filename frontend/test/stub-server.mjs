#!/usr/bin/env node
/**
 * Stub API server — a TEST DOUBLE, not the project's backend.
 *
 * It exists for one reason: the React client's live mode has to be exercised
 * against real HTTP before the Express API is ready, otherwise the first time
 * anyone points the app at a real server is also the first time that code path
 * has ever run. It implements code/API_CONTRACT.md as literally as possible and
 * nothing else — no persistence, no auth, no real matching.
 *
 * The actual backend and matching engine are Person B's deliverable. Do not
 * build on this file.
 *
 *   node test/stub-server.mjs [--port 4000]
 */

import { createServer } from 'node:http'

const portIdx = process.argv.indexOf('--port')
const PORT = Number(portIdx !== -1 ? process.argv[portIdx + 1] : 4000)

const iso = (d = new Date()) => new Date(d).toISOString()
const minutes = (n) => iso(Date.now() + n * 60000)
let seq = 0
const id = (p) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`

// ------------------------------------------------------------------- state

const db = {
  session: { id: 'u_1', name: 'Hardik Pajiala', role: 'donor', recipient_id: 'rc_1' },
  recipients: [
    { id: 'rc_1', org_name: 'Seva Sadan Shelter', contact_name: 'R. Kaur', phone: '+91 98555 10101',
      locality: 'Model Town, Patiala', service_radius_km: 8, daily_capacity_servings: 120,
      accepts_food_types: ['VEG', 'CONTAINS_DAIRY'], has_refrigeration: false,
      verification_status: 'APPROVED', trust_score: 0.92, servings_used_today: 40 },
  ],
  donations: [], events: [], offers: [], notifications: [], feedback: [],
}

const GEO = { 'thapar institute, patiala': [30.3548, 76.3626], 'model town, patiala': [30.3398, 76.3869] }
const geocode = (s) => GEO[String(s).trim().toLowerCase()] ?? [30.3548, 76.3626]

const addEvent = (donation_id, from_status, to_status, note) =>
  db.events.push({ id: id('ev'), donation_id, from_status, to_status, at: iso(), actor: 'system', note })

const notify = (type, title, body, donation_id = null) =>
  db.notifications.push({ id: id('nt'), type, title, body, donation_id, created_at: iso(), read_at: null })

// ------------------------------------------------------------------ helpers

class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message); this.status = status; this.code = code; this.fields = fields
  }
}
const fail = (s, c, m, f) => { throw new HttpError(s, c, m, f) }
const findDonation = (i) => db.donations.find((d) => d.id === i) ?? fail(404, 'NOT_FOUND', 'Donation not found.')

const TRANSITIONS = {
  POSTED: ['MATCHED', 'EXPIRED'], MATCHED: ['ACCEPTED', 'POSTED', 'EXPIRED'],
  ACCEPTED: ['PICKED_UP', 'EXPIRED'], PICKED_UP: ['COMPLETED'], COMPLETED: [], EXPIRED: [],
}
const TRANSITION_ACTOR = { PICKED_UP: 'donor', COMPLETED: 'recipient' }

function runMatcher(d) {
  const eligible = db.recipients.filter((r) =>
    r.verification_status === 'APPROVED' &&
    r.accepts_food_types.includes(d.food_type) &&
    r.daily_capacity_servings - r.servings_used_today >= d.servings)

  if (!eligible.length) { d.match_state = 'WAITLISTED'; return }

  const r = eligible[0]
  db.offers.push({
    id: id('of'), donation_id: d.id, recipient_id: r.id, rank: 1, score: 0.81,
    score_components: { proximity: 0.9, urgency: 0.4, capacity_fit: 0.6, fairness: r.trust_score },
    distance_km: 2.87, offered_at: iso(), responds_by: minutes(15), response: 'PENDING', responded_at: null,
  })
  d.status = 'MATCHED'
  d.match_state = 'OFFERED'
  d.current_offer = { recipient_name: r.org_name, expires_at: minutes(15) }
  addEvent(d.id, 'POSTED', 'MATCHED', `Offered to ${r.org_name}`)
  notify('OFFER_RECEIVED', `New offer: ${d.servings} servings`, `2.87 km away`, d.id)
}

/** The donor never receives the pickup code — see API_CONTRACT.md § field visibility. */
const forViewer = (d) =>
  db.session.role === 'recipient' && d.matched_recipient_id === db.session.recipient_id
    ? d : { ...d, pickup_code: null }

// ------------------------------------------------------------------- routes

function route(method, seg, query, body) {
  const [head, a, b] = seg

  if (head === 'session' && method === 'GET' && !a) return [200, db.session]

  if (head === 'donations') {
    if (method === 'POST' && !a) {
      const f = {}
      if (!body?.food_description?.trim()) f.food_description = 'Describe what the food is'
      if (!Number.isInteger(body?.servings) || body.servings < 1) f.servings = 'Enter a whole number of servings'
      if (!body?.pickup_locality?.trim()) f.pickup_locality = 'Where should it be collected from?'
      if (!body?.expires_at) f.expires_at = 'Set a collection deadline'
      else if (new Date(body.expires_at) <= new Date()) f.expires_at = 'Deadline must be in the future'
      if (Object.keys(f).length) fail(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', f)

      const [lat, lng] = geocode(body.pickup_locality)
      const d = {
        id: id('dn'), donor: { id: db.session.id, name: db.session.name, phone: null },
        food_type: body.food_type ?? 'VEG', food_description: body.food_description.trim(),
        servings: body.servings, expires_at: body.expires_at,
        pickup_locality: body.pickup_locality.trim(), pickup_lat: lat, pickup_lng: lng,
        status: 'POSTED', match_state: 'UNMATCHED', created_at: iso(),
        photo_url: null, notes: body.notes ?? null, current_offer: null,
        pickup_code: null, matched_recipient_id: null,
      }
      db.donations.push(d)
      addEvent(d.id, null, 'POSTED', 'Listing created')
      runMatcher(d)
      return [201, forViewer(d)]
    }
    if (method === 'GET' && !a) return [200, { items: db.donations.map(forViewer) }]
    if (method === 'GET' && a && !b) return [200, forViewer(findDonation(a))]
    if (method === 'GET' && b === 'events')
      return [200, { items: db.events.filter((e) => e.donation_id === a)
        .sort((x, y) => new Date(x.at) - new Date(y.at)) }]

    if (method === 'POST' && b === 'transitions') {
      const d = findDonation(a)
      const to = body?.to
      if (!TRANSITIONS[d.status]?.includes(to))
        fail(409, 'INVALID_TRANSITION', `A donation that is ${d.status.toLowerCase()} cannot move to ${String(to).toLowerCase()}.`)
      const required = TRANSITION_ACTOR[to]
      if (required && db.session.role !== required && db.session.role !== 'admin')
        fail(403, 'FORBIDDEN', required === 'donor'
          ? 'Only the donor can confirm the handover.'
          : 'Only the collecting organisation can confirm receipt.')
      if (to === 'PICKED_UP') {
        if (!body?.pickup_code) fail(400, 'VALIDATION_FAILED', 'Enter the pickup code.', { pickup_code: 'required' })
        if (body.pickup_code.trim().toUpperCase() !== d.pickup_code)
          fail(400, 'VALIDATION_FAILED', 'That pickup code does not match.', { pickup_code: 'incorrect code' })
      }
      const from = d.status
      d.status = to
      addEvent(d.id, from, to, null)
      return [200, forViewer(d)]
    }
  }

  if (head === 'offers') {
    if (method === 'GET' && !a) {
      const want = query.get('status') ?? 'PENDING'
      const items = db.offers
        .filter((o) => db.session.role === 'admin' || o.recipient_id === db.session.recipient_id)
        .filter((o) => want === 'ALL' || o.response === want)
        .map((o) => ({ ...o, donation: db.donations.find((d) => d.id === o.donation_id) }))
      return [200, { items }]
    }
    if (method === 'POST' && (b === 'accept' || b === 'decline')) {
      const o = db.offers.find((x) => x.id === a) ?? fail(404, 'NOT_FOUND', 'Offer not found.')
      if (o.recipient_id !== db.session.recipient_id && db.session.role !== 'admin')
        fail(403, 'FORBIDDEN', 'This offer was made to a different organisation.')
      if (o.response !== 'PENDING') fail(409, 'INVALID_TRANSITION', 'You have already responded to this offer.')
      if (new Date(o.responds_by) < new Date()) { o.response = 'TIMEOUT'; fail(409, 'OFFER_EXPIRED', 'This offer timed out and has been passed on.') }

      const d = findDonation(o.donation_id)
      o.responded_at = iso()
      if (b === 'accept') {
        o.response = 'ACCEPTED'
        const r = db.recipients.find((x) => x.id === o.recipient_id)
        d.status = 'ACCEPTED'; d.match_state = 'ASSIGNED'
        d.matched_recipient_id = r.id
        d.pickup_code = 'K4T9QX'
        d.donor.phone = '+91 98555 40404'
        d.current_offer = null
        addEvent(d.id, 'MATCHED', 'ACCEPTED', `Accepted by ${r.org_name}`)
        notify('OFFER_ACCEPTED', 'Your donation was accepted', `${r.org_name} will collect it.`, d.id)
      } else {
        o.response = 'DECLINED'
        d.status = 'POSTED'; d.match_state = 'UNMATCHED'; d.current_offer = null
        addEvent(d.id, 'MATCHED', 'POSTED', 'Declined — returned to pool')
      }
      return [200, { offer: o, donation: forViewer(d) }]
    }
  }

  if (head === 'recipients') {
    if (method === 'GET' && !a) return [200, { items: db.recipients }]
    if (method === 'GET' && a === 'me') return [200, db.recipients.find((r) => r.id === db.session.recipient_id)]
    if (method === 'POST' && !a) {
      const f = {}
      if (!body?.org_name?.trim()) f.org_name = 'Organisation name is required'
      if (!body?.locality?.trim()) f.locality = 'Service locality is required'
      if (Object.keys(f).length) fail(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', f)
      const r = { id: id('rc'), ...body, verification_status: 'PENDING', trust_score: 0.5, servings_used_today: 0 }
      db.recipients.push(r)
      return [201, r]
    }
  }

  if (head === 'notifications') {
    if (method === 'GET' && !a)
      return [200, { items: [...db.notifications].reverse(), unread: db.notifications.filter((n) => !n.read_at).length }]
    if (method === 'POST' && a === 'read-all') {
      db.notifications.forEach((n) => { n.read_at ??= iso() }); return [200, { unread: 0 }]
    }
    if (method === 'POST' && b === 'read') {
      const n = db.notifications.find((x) => x.id === a) ?? fail(404, 'NOT_FOUND', 'Notification not found.')
      n.read_at = iso(); return [200, n]
    }
  }

  if (head === 'metrics') {
    if (a === 'summary') {
      const completed = db.donations.filter((d) => d.status === 'COMPLETED')
      return [200, {
        servings_redistributed: completed.reduce((s, d) => s + d.servings, 0),
        donations_total: db.donations.length,
        donations_completed: completed.length,
        donations_expired: db.donations.filter((d) => d.status === 'EXPIRED').length,
        rescue_rate: db.donations.length ? completed.length / db.donations.length : 0,
        median_ttm_minutes: 17.5,
        offer_acceptance_rate: 0.71,
        mean_distance_km: 3.2,
        clarity_score_mean: db.feedback.length
          ? db.feedback.reduce((s, f) => s + f.score, 0) / db.feedback.length : null,
      }]
    }
    if (a === 'ttm') return [200, { items: [{ bucket: iso().slice(0, 10), median_ttm_minutes: 17.5, n: 1 }] }]
  }

  if (head === 'feedback' && a === 'clarity' && method === 'POST') {
    if (!Number.isInteger(body?.score) || body.score < 1 || body.score > 5)
      fail(400, 'VALIDATION_FAILED', 'Rating must be a whole number from 1 to 5.', { score: 'must be 1–5' })
    db.feedback.push({ ...body, at: iso() })
    return [201, { ok: true }]
  }

  fail(404, 'NOT_FOUND', `No route for ${method} /api/${seg.join('/')}`)
}

// ------------------------------------------------------------------- server

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)

  // The browser calls this cross-origin when not going through the Vite proxy.
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? '*')
  res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return }

  let body
  if (req.method !== 'GET') {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const raw = Buffer.concat(chunks).toString()
    if (raw) { try { body = JSON.parse(raw) } catch { body = undefined } }
  }

  const seg = url.pathname.split('/').filter(Boolean)
  if (seg[0] !== 'api') {
    res.writeHead(404, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not an API route.' } }))
    return
  }

  try {
    const [status, payload] = route(req.method, seg.slice(1), url.searchParams, body)
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload))
    console.log(`  ${req.method} ${url.pathname} -> ${status}`)
  } catch (e) {
    const status = e.status ?? 500
    const error = { code: e.code ?? 'INTERNAL', message: e.message }
    if (e.fields) error.fields = e.fields
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error }))
    console.log(`  ${req.method} ${url.pathname} -> ${status} ${error.code}`)
  }
}).listen(PORT, () => {
  console.log(`\n  Stub API (test double) on http://localhost:${PORT}`)
  console.log(`  Implements code/API_CONTRACT.md. Not the project backend.\n`)
})
