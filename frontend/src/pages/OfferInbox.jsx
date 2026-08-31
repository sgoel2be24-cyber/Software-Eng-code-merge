import { useState } from 'react'
import { api } from '../api/client.js'
import { useApi, useMutation, useTicker } from '../hooks/useApi.js'
import { FOOD_TYPE_LABEL, relative, minutesUntil, dateTimeOf } from '../lib/format.js'

/**
 * Recipient's offer inbox — accept or decline a match.
 *
 * The response window is the thing that makes this screen work or fail: an
 * organisation needs to see at a glance how long they have before the donation
 * is passed on. So the countdown is the most prominent element on each card and
 * turns to the signal colour under five minutes.
 */
export function OfferInbox() {
  const { data, loading, error, reload } = useApi(() => api.listOffers('PENDING'), [])
  useTicker(15000)

  if (loading) return <div className="stack" aria-busy="true">{[0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 150 }} />)}</div>
  if (error) return <div className="banner" data-kind="error" role="alert">{error.message}</div>

  const items = data?.items ?? []

  return (
    <>
      <div className="page-head">
        <h1>Offers</h1>
        <p className="muted">Donations matched to your organisation.</p>
      </div>

      {items.length === 0 ? (
        <div className="empty">
          <p>No open offers.</p>
          <p className="muted">You will be notified when a nearby donation matches your capacity.</p>
        </div>
      ) : (
        <div className="stack">{items.map((o) => <OfferCard key={o.id} offer={o} onDone={reload} />)}</div>
      )}
    </>
  )
}

function OfferCard({ offer, onDone }) {
  const [showWhy, setShowWhy] = useState(false)
  const accept = useMutation(() => api.acceptOffer(offer.id))
  const decline = useMutation((reason) => api.declineOffer(offer.id, reason))

  const d = offer.donation
  const minsLeft = minutesUntil(offer.responds_by)
  const critical = minsLeft <= 5
  const busy = accept.busy || decline.busy
  const err = accept.error || decline.error

  const run = async (fn, arg) => { const r = await fn(arg); if (r.ok) onDone() }

  return (
    <article className="card stack">
      <div className="spread">
        <strong style={{ fontSize: '1.05rem' }}>{d.servings} servings</strong>
        <span className="pill" data-urgent={critical}>
          {minsLeft > 0 ? `${minsLeft} min to reply` : 'Expired'}
        </span>
      </div>

      <p>{d.food_description}</p>

      <div className="row" style={{ gap: 8 }}>
        <span className="muted">{FOOD_TYPE_LABEL[d.food_type]}</span>
        <span className="muted" aria-hidden="true">·</span>
        <span className="muted">{offer.distance_km} km away</span>
        <span className="muted" aria-hidden="true">·</span>
        <span className="muted">collect by {dateTimeOf(d.expires_at)}</span>
      </div>

      <div className="muted">Pickup from {d.pickup_locality}</div>

      {/* The proposal requires every offer to store its score components so an
          allocation can be explained after the fact. This is where that reaches
          a human being rather than sitting in a database column. */}
      <button className="btn-sm" onClick={() => setShowWhy((s) => !s)} aria-expanded={showWhy}
        style={{ alignSelf: 'flex-start' }}>
        {showWhy ? 'Hide' : 'Why was this offered to us?'}
      </button>

      {showWhy && (
        <div className="stack" style={{ background: 'var(--surface-2)', padding: 12, borderRadius: 8, gap: 8 }}>
          {Object.entries(offer.score_components).map(([k, v]) => (
            <ScoreBar key={k} label={LABELS[k] ?? k} value={v} />
          ))}
          <p className="hint">
            Overall fit {Math.round(offer.score * 100)}%. Ranked #{offer.rank} of the organisations
            eligible for this donation.
          </p>
        </div>
      )}

      {err && <div className="banner" data-kind="error" role="alert">{err.message}</div>}

      <div className="row" style={{ gap: 8 }}>
        <button className="btn-primary" style={{ flex: 1 }} disabled={busy || minsLeft <= 0}
          onClick={() => run(accept.mutate)}>
          {accept.busy ? 'Accepting…' : 'Accept'}
        </button>
        <button className="btn-danger" style={{ flex: 1 }} disabled={busy || minsLeft <= 0}
          onClick={() => run(decline.mutate, 'Cannot collect in time')}>
          {decline.busy ? 'Declining…' : 'Decline'}
        </button>
      </div>
      <p className="hint">Declining passes this to the next best organisation straight away.</p>
    </article>
  )
}

const LABELS = {
  proximity: 'How close you are',
  urgency: 'How soon it expires',
  capacity_fit: 'Fits your remaining capacity',
  fairness: 'Fair rotation between organisations',
}

function ScoreBar({ label, value }) {
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="spread" style={{ fontSize: '.8125rem' }}>
        <span>{label}</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(value * 100)}%</span>
      </div>
      <div style={{ height: 6, background: 'var(--line)', borderRadius: 999, overflow: 'hidden' }}>
        <div style={{ width: `${value * 100}%`, height: '100%', background: 'var(--accent)' }} />
      </div>
    </div>
  )
}
