/** Display helpers. Everything the user reads as a date/number passes through here. */

export const STATUS_LABEL = {
  POSTED: 'Posted', MATCHED: 'Matched', ACCEPTED: 'Accepted',
  PICKED_UP: 'Picked up', COMPLETED: 'Completed', EXPIRED: 'Expired',
}

export const FOOD_TYPE_LABEL = {
  VEG: 'Vegetarian', NON_VEG: 'Non-vegetarian', VEGAN: 'Vegan',
  CONTAINS_EGG: 'Contains egg', CONTAINS_DAIRY: 'Contains dairy',
}

export const timeOf = (t) =>
  new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })

export const dateTimeOf = (t) =>
  new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** "in 2h 15m" / "12m ago" — the timeline reads better relative than absolute. */
export function relative(t) {
  const diff = new Date(t) - Date.now()
  const past = diff < 0
  const mins = Math.round(Math.abs(diff) / 60000)
  if (mins < 1) return past ? 'just now' : 'in under a minute'
  const body = mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`
  return past ? `${body} ago` : `in ${body}`
}

export const minutesUntil = (t) => Math.round((new Date(t) - Date.now()) / 60000)

/** A donation is urgent when under an hour of its collection window remains. */
export const isUrgent = (expires_at) => {
  const m = minutesUntil(expires_at)
  return m > 0 && m <= 60
}

export const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`)
export const num = (v, unit = '') => (v == null ? '—' : `${v}${unit}`)

/** Value for a datetime-local input, in the browser's own timezone. */
export function toLocalInputValue(date) {
  const d = new Date(date)
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}
