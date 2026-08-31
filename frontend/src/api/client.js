import { mockRequest } from './mock/handlers.js'

const MODE = import.meta.env.VITE_API_MODE ?? 'mock'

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
 * switch a one-line change instead of a refactor, and it is why the UI can be
 * finished and demoed before the Express API exists.
 */
async function request(method, path, body) {
  if (MODE === 'mock') return mockRequest(method, path, body)

  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  const text = await res.text()
  const payload = text ? JSON.parse(text) : null

  if (!res.ok) {
    const e = payload?.error ?? { code: 'UNKNOWN', message: `Request failed (${res.status})` }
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
