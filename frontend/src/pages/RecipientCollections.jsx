import { Link } from 'react-router-dom'
import { api } from '../api/client.js'
import { useApi, useTicker } from '../hooks/useApi.js'
import { STATUS_LABEL, FOOD_TYPE_LABEL, relative, dateTimeOf, isUrgent } from '../lib/format.js'

const OPEN = ['ACCEPTED', 'PICKED_UP']

/**
 * What a recipient organisation has committed to collect.
 *
 * Without this screen an accepted offer disappears: the organisation has agreed
 * to collect food and has nowhere to see where it is, when it must be collected
 * by, or the pickup code they have to read out at the handover.
 */
export function RecipientCollections() {
  const { data, loading, error } = useApi(() => api.listDonations(), [])
  useTicker(30000)

  if (loading) return <div className="stack" aria-busy="true">{[0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 120 }} />)}</div>
  if (error) return <div className="banner" data-kind="error" role="alert">{error.message}</div>

  const items = data?.items ?? []
  const open = items.filter((d) => OPEN.includes(d.status))
  const past = items.filter((d) => !OPEN.includes(d.status))

  return (
    <>
      <div className="page-head">
        <h1>Collections</h1>
        <p className="muted">Donations your organisation has accepted.</p>
      </div>

      {items.length === 0 ? (
        <div className="empty">
          <p>Nothing accepted yet.</p>
          <p className="muted">Accepted offers appear here with their pickup code.</p>
        </div>
      ) : (
        <div className="stack-lg">
          {open.length > 0 && (
            <section className="stack">
              <h2>To collect</h2>
              {open.map((d) => <CollectionCard key={d.id} d={d} />)}
            </section>
          )}
          {past.length > 0 && (
            <section className="stack">
              <h2>Past collections</h2>
              {past.map((d) => <CollectionCard key={d.id} d={d} />)}
            </section>
          )}
        </div>
      )}
    </>
  )
}

function CollectionCard({ d }) {
  const live = OPEN.includes(d.status)
  const urgent = live && isUrgent(d.expires_at)

  return (
    <Link to={`/donations/${d.id}`} className="card stack"
      style={{ textDecoration: 'none', color: 'inherit', gap: 8 }}>
      <div className="spread">
        <strong>{d.servings} servings</strong>
        <span className="pill" data-status={d.status}>{STATUS_LABEL[d.status]}</span>
      </div>
      <div className="muted">{d.food_description}</div>
      <div className="row" style={{ gap: 8 }}>
        <span className="muted">{FOOD_TYPE_LABEL[d.food_type]}</span>
        <span className="muted" aria-hidden="true">·</span>
        <span className="muted">{d.pickup_locality}</span>
      </div>

      {live && (
        <>
          <span className="pill" data-urgent={urgent} style={{ alignSelf: 'flex-start' }}>
            Collect by {dateTimeOf(d.expires_at)} · {relative(d.expires_at)}
          </span>
          {d.status === 'ACCEPTED' && d.pickup_code && (
            <div className="row" style={{ gap: 10 }}>
              <span className="muted" style={{ fontSize: '.8125rem' }}>Pickup code</span>
              <span className="mono-code">{d.pickup_code}</span>
            </div>
          )}
          {d.donor.phone && <div className="muted">Contact {d.donor.name} · {d.donor.phone}</div>}
        </>
      )}
    </Link>
  )
}
