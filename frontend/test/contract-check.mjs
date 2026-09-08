#!/usr/bin/env node
/**
 * Contract conformance check.
 *
 * Walks the endpoints in code/API_CONTRACT.md against a running API and reports
 * which ones match the agreed shape. It is not a test of the backend's internal
 * correctness — it answers one question: can the React client talk to this
 * server without changes?
 *
 *   node test/contract-check.mjs                     # http://localhost:4000
 *   node test/contract-check.mjs http://host:3000
 *   node test/contract-check.mjs --token <jwt>
 *
 * Exits non-zero if any required check fails, so CI can gate on it.
 */

const args = process.argv.slice(2)
const tokenIdx = args.indexOf('--token')
const TOKEN = tokenIdx !== -1 ? args[tokenIdx + 1] : process.env.FB_TOKEN
const BASE = (args.find((a) => a.startsWith('http')) ?? 'http://localhost:4000').replace(/\/$/, '')

const DONATION_STATUS = ['POSTED', 'MATCHED', 'ACCEPTED', 'PICKED_UP', 'COMPLETED', 'EXPIRED']
const OFFER_RESPONSE = ['PENDING', 'ACCEPTED', 'DECLINED', 'TIMEOUT']
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

const results = []
let ctx = {}

function record(name, ok, detail, required = true) {
  results.push({ name, ok, detail, required })
}

async function check(name, fn, { required = true } = {}) {
  try {
    const detail = await fn()
    record(name, true, detail ?? '', required)
  } catch (e) {
    record(name, false, e.message, required)
  }
}

async function call(method, path, body) {
  let res
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) {
    throw new Error(`cannot reach ${BASE} (${e.cause?.code ?? e.message})`)
  }
  const text = await res.text()
  let json = null
  if (text) {
    try { json = JSON.parse(text) }
    catch { throw new Error(`HTTP ${res.status} body is not JSON: ${text.slice(0, 80)}`) }
  }
  return { status: res.status, json }
}

/** Assertion helpers — each throws a message naming exactly what was wrong. */
const must = (cond, msg) => { if (!cond) throw new Error(msg) }
const has = (o, k) => must(o && Object.prototype.hasOwnProperty.call(o, k), `missing field "${k}"`)
const isIso = (v, k) => must(typeof v === 'string' && ISO.test(v), `"${k}" is not ISO-8601 (got ${JSON.stringify(v)})`)
const oneOf = (v, set, k) => must(set.includes(v), `"${k}" is "${v}", not one of ${set.join('|')}`)

function assertDonation(d) {
  for (const k of ['id', 'food_type', 'servings', 'expires_at', 'pickup_locality', 'status', 'created_at', 'donor']) has(d, k)
  oneOf(d.status, DONATION_STATUS, 'status')
  isIso(d.expires_at, 'expires_at')
  isIso(d.created_at, 'created_at')
  must(Number.isInteger(d.servings), '"servings" must be a whole number')
  has(d.donor, 'name')
}

// ---------------------------------------------------------------- the checks

await check('GET /api/session returns the caller', async () => {
  const { status, json } = await call('GET', '/session')
  must(status === 200, `expected 200, got ${status}`)
  has(json, 'id'); has(json, 'role')
  oneOf(json.role, ['donor', 'recipient', 'admin'], 'role')
  ctx.session = json
  return `role=${json.role}`
})

await check('POST /api/donations rejects an invalid body with the error envelope', async () => {
  const { status, json } = await call('POST', '/donations', { servings: -5 })
  must(status === 400, `expected 400, got ${status}`)
  has(json, 'error'); has(json.error, 'code'); has(json.error, 'message')
  must(json.error.code === 'VALIDATION_FAILED', `expected code VALIDATION_FAILED, got ${json.error.code}`)
  must(json.error.fields && typeof json.error.fields === 'object',
       'expected error.fields so the form can show errors inline')
  return `fields: ${Object.keys(json.error.fields).join(', ')}`
})

await check('POST /api/donations creates a donation', async () => {
  const { status, json } = await call('POST', '/donations', {
    food_type: 'VEG',
    food_description: 'Contract check — rice and dal',
    servings: 30,
    expires_at: new Date(Date.now() + 3 * 3600e3).toISOString(),
    pickup_locality: 'Thapar Institute, Patiala',
  })
  must(status === 201, `expected 201, got ${status}`)
  assertDonation(json)
  must(json.pickup_code == null, 'pickup_code must be null for the donor — the collector holds it')
  ctx.donation = json
  return `id=${json.id} status=${json.status}`
})

await check('POST /api/donations geocodes server-side', async () => {
  must(ctx.donation, 'no donation from the previous step')
  has(ctx.donation, 'pickup_lat'); has(ctx.donation, 'pickup_lng')
  must(typeof ctx.donation.pickup_lat === 'number', 'pickup_lat must be a number')
  return `${ctx.donation.pickup_lat}, ${ctx.donation.pickup_lng}`
})

await check('GET /api/donations is a scoped collection', async () => {
  const { status, json } = await call('GET', '/donations')
  must(status === 200, `expected 200, got ${status}`)
  has(json, 'items'); must(Array.isArray(json.items), '"items" must be an array')
  if (json.items.length) assertDonation(json.items[0])
  return `${json.items.length} item(s)`
})

await check('GET /api/donations/:id', async () => {
  must(ctx.donation, 'no donation to fetch')
  const { status, json } = await call('GET', `/donations/${ctx.donation.id}`)
  must(status === 200, `expected 200, got ${status}`)
  assertDonation(json)
  return json.status
})

await check('GET /api/donations/:id/events returns an ascending timeline', async () => {
  must(ctx.donation, 'no donation to fetch')
  const { status, json } = await call('GET', `/donations/${ctx.donation.id}/events`)
  must(status === 200, `expected 200, got ${status}`)
  has(json, 'items'); must(Array.isArray(json.items), '"items" must be an array')
  must(json.items.length > 0, 'a created donation must already have a POSTED event for TTM')
  for (const e of json.items) { has(e, 'to_status'); isIso(e.at, 'at') }
  const times = json.items.map((e) => new Date(e.at).getTime())
  must(times.every((t, i) => i === 0 || t >= times[i - 1]), 'events must be ascending by "at"')
  return `${json.items.length} event(s)`
})

await check('GET /api/donations/:id returns 404 for an unknown id', async () => {
  const { status, json } = await call('GET', '/donations/definitely-not-a-real-id')
  must(status === 404, `expected 404, got ${status}`)
  has(json, 'error')
  must(json.error.code === 'NOT_FOUND', `expected code NOT_FOUND, got ${json.error.code}`)
  return json.error.code
})

await check('GET /api/offers returns scored offers', async () => {
  const { status, json } = await call('GET', '/offers?status=PENDING')
  must(status === 200, `expected 200, got ${status}`)
  has(json, 'items'); must(Array.isArray(json.items), '"items" must be an array')
  if (json.items.length) {
    const o = json.items[0]
    for (const k of ['id', 'donation', 'score', 'score_components', 'responds_by', 'response']) has(o, k)
    oneOf(o.response, OFFER_RESPONSE, 'response')
    isIso(o.responds_by, 'responds_by')
    for (const k of ['proximity', 'urgency', 'capacity_fit', 'fairness']) has(o.score_components, k)
    ctx.offer = o
  }
  return `${json.items.length} pending offer(s)`
}, { required: false })

await check('GET /api/notifications reports an unread count', async () => {
  const { status, json } = await call('GET', '/notifications')
  must(status === 200, `expected 200, got ${status}`)
  has(json, 'items'); has(json, 'unread')
  must(Number.isInteger(json.unread), '"unread" must be a whole number')
  return `${json.items.length} item(s), ${json.unread} unread`
})

await check('GET /api/metrics/summary carries every evaluation metric', async () => {
  const { status, json } = await call('GET', '/metrics/summary')
  must(status === 200, `expected 200, got ${status}`)
  for (const k of ['servings_redistributed', 'donations_total', 'donations_completed',
                   'donations_expired', 'rescue_rate', 'median_ttm_minutes',
                   'offer_acceptance_rate', 'mean_distance_km', 'clarity_score_mean']) has(json, k)
  return `TTM=${json.median_ttm_minutes} rescue=${json.rescue_rate}`
})

await check('GET /api/metrics/ttm returns a bucketed series', async () => {
  const { status, json } = await call('GET', '/metrics/ttm?bucket=day')
  must(status === 200, `expected 200, got ${status}`)
  has(json, 'items'); must(Array.isArray(json.items), '"items" must be an array')
  if (json.items.length) { has(json.items[0], 'bucket'); has(json.items[0], 'median_ttm_minutes') }
  return `${json.items.length} bucket(s)`
})

await check('POST /api/feedback/clarity accepts a 1-5 rating', async () => {
  must(ctx.donation, 'no donation to rate')
  const { status } = await call('POST', '/feedback/clarity', {
    donation_id: ctx.donation.id, role: 'donor', score: 4,
  })
  must(status === 201 || status === 200, `expected 201, got ${status}`)
  return 'accepted'
}, { required: false })

await check('POST /transitions rejects an illegal transition', async () => {
  must(ctx.donation, 'no donation to transition')
  const { status, json } = await call('POST', `/donations/${ctx.donation.id}/transitions`, { to: 'COMPLETED' })
  must(status === 409 || status === 403, `expected 409 INVALID_TRANSITION or 403, got ${status}`)
  has(json, 'error')
  return json.error.code
})

// ------------------------------------------------------------------- report

const pad = (s, n) => s + ' '.repeat(Math.max(0, n - s.length))
const failed = results.filter((r) => !r.ok && r.required)
const warned = results.filter((r) => !r.ok && !r.required)

console.log(`\n  Contract check against ${BASE}`)
console.log(`  ${'─'.repeat(72)}`)
for (const r of results) {
  const mark = r.ok ? '  PASS' : r.required ? '  FAIL' : '  WARN'
  console.log(`${mark}  ${pad(r.name, 58)} ${r.detail}`)
}
console.log(`  ${'─'.repeat(72)}`)
console.log(`  ${results.filter((r) => r.ok).length} passed · ${failed.length} failed · ${warned.length} optional not met\n`)

if (failed.length) {
  console.log('  The client cannot talk to this server until these are fixed:')
  for (const f of failed) console.log(`    · ${f.name}\n      ${f.detail}`)
  console.log('\n  Shapes are specified in code/API_CONTRACT.md.\n')
  process.exit(1)
}
console.log('  This server satisfies the contract the React client expects.\n')
