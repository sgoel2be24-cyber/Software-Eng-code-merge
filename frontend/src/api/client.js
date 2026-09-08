import { mockRequest } from './mock/handlers.js'

const MODE = import.meta.env.VITE_API_MODE ?? 'mock'

// Empty means same-origin: in development the Vite proxy forwards /api to the
// Express server. A deployed frontend talking to an API on another host sets
// this to that origin, e.g. https://foodbridge-api.onrender.com
const BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')

const TIMEOUT_MS = Number(import.meta.env.VITE_API_TIMEOUT ?? 15000)

export class ApiError extends Error {
  constructor({ code, message, fields }, status) {
    super(message)
    this.code = code
    this.fields = fields ?? {}
    this.status = status
  }
}

/**
 * Single entry point for every network call in the app.
 *
 * Components never call fetch() directly. That is what makes the mock/live
 * switch a one-line change instead of a refactor, and it is why the UI could be
 * finished and demoed before the Express API existed.
 *
 * Everything that can go wrong on a real network is turned into an ApiError
 * with a message worth showing a user. A raw "Failed to fetch" on screen tells
 * nobody anything.
 */
async function request(method, path, body) {
  if (MODE === 'mock') return mockRequest(method, path, body)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  let res
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      credentials: 'include',
    })
  } catch (e) {
    // fetch rejects only on network-level failure: server down, DNS, CORS,
    // or our own abort. None of these produce a response to read.
    throw new ApiError({
      code: e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: e.name === 'AbortError'
        ? 'The server took too long to respond. Check your connection and try again.'
        : 'Could not reach the server. Check your connection and try again.',
    }, 0)
  } finally {
    clearTimeout(timer)
  }

  const text = await res.text()

  let payload = null
  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      // A proxy or crashed server can answer with an HTML error page. Parsing
      // that would throw a SyntaxError far from the cause, so name it here.
      throw new ApiError({
        code: 'BAD_RESPONSE',
        message: `The server returned an unreadable response (HTTP ${res.status}).`,
      }, res.status)
    }
  }

  if (!res.ok) {
    const e = payload?.error ?? {
      code: 'UNKNOWN',
      message: `Request failed (HTTP ${res.status}).`,
    }
    throw new ApiError(e, res.status)
  }
  return payload
}

function token() {
  try {
    return localStorage.getItem('fb.token')
  } catch {
    return null
  }
}

export const api = {
  // Session
  getSession: () => request('GET', '/session'),
  // Development affordance only — see API_CONTRACT.md. The real API derives the
  // role from the auth token, so this route does not exist there.
  setSessionRole: (role, recipient_id) => {
    if (MODE !== 'mock') {
      return Promise.reject(new ApiError(
        { code: 'FORBIDDEN', message: 'Role switching is not available against the live API.' }, 403))
    }
    return request('POST', '/session/role', { role, recipient_id })
  },

  // Donations
  createDonation: (d) => request('POST', '/donations', d),
  listDonations: () => request('GET', '/donations'),
  getDonation: (id) => request('GET', `/donations/${id}`),
  getEvents: (id) => request('GET', `/donations/${id}/events`),
  transition: (id, to, extra) => request('POST', `/donations/${id}/transitions`, { to, ...extra }),

  // Offers
  listOffers: (status = 'PENDING') => request('GET', `/offers?status=${status}`),
  acceptOffer: (id) => request('POST', `/offers/${id}/accept`),
  declineOffer: (id, reason) => request('POST', `/offers/${id}/decline`, { reason }),

  // Recipients
  registerRecipient: (d) => request('POST', '/recipients', d),
  listRecipients: () => request('GET', '/recipients'),
  getMyRecipient: () => request('GET', '/recipients/me'),

  // Notifications
  listNotifications: () => request('GET', '/notifications'),
  readNotification: (id) => request('POST', `/notifications/${id}/read`),
  readAllNotifications: () => request('POST', '/notifications/read-all'),

  // Metrics
  metricsSummary: () => request('GET', '/metrics/summary'),
  metricsTtm: () => request('GET', '/metrics/ttm?bucket=day'),

  // Feedback
  submitClarity: (d) => request('POST', '/feedback/clarity', d),
}

export const apiMode = MODE
