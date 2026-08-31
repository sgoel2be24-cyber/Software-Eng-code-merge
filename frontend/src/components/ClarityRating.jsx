import { useState } from 'react'
import { api } from '../api/client.js'

/**
 * The "user clarity" secondary evaluation metric from the proposal:
 * donor- and recipient-reported clarity of the status timeline, 1-5.
 *
 * Shown once a donation reaches COMPLETED. The score goes to
 * POST /api/feedback/clarity and surfaces on the admin dashboard as
 * clarity_score_mean — this is the frontend's own measured contribution to the
 * project's evaluation, so it must actually be collected during the pilot.
 */
export function ClarityRating({ donationId, role = 'donor' }) {
  const [score, setScore] = useState(0)
  const [hover, setHover] = useState(0)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (value) => {
    setScore(value)
    setBusy(true)
    try {
      await api.submitClarity({ donation_id: donationId, role, score: value })
      setSent(true)
    } catch { /* a failed rating must never block the screen */ }
    setBusy(false)
  }

  if (sent) return <p className="muted">Thanks — that helps us measure how clear the status updates are.</p>

  return (
    <div className="stack">
      <p style={{ fontWeight: 600, fontSize: '.9375rem' }}>
        How clear was the status of this donation?
      </p>
      <div className="stars" role="radiogroup" aria-label="Clarity rating, 1 to 5">
        {[1, 2, 3, 4, 5].map((v) => (
          <button key={v} type="button" className="star" role="radio"
            aria-checked={score === v} aria-label={`${v} out of 5`} disabled={busy}
            data-on={v <= (hover || score)}
            onMouseEnter={() => setHover(v)} onMouseLeave={() => setHover(0)}
            onFocus={() => setHover(v)} onBlur={() => setHover(0)}
            onClick={() => submit(v)}>
            ★
          </button>
        ))}
      </div>
      <span className="hint">1 = confusing, 5 = completely clear</span>
    </div>
  )
}
