import { Link } from 'react-router-dom'
import { api } from '../api/client.js'
import { useApi, useTicker } from '../hooks/useApi.js'
import { STATUS_LABEL, FOOD_TYPE_LABEL, relative, isUrgent } from '../lib/format.js'

export function DonorDonations() {
  const { data, loading, error } = useApi(() => api.listDonations(), [])
  useTicker(30000) // keeps "expires in …" honest without refetching

  if (loading) return <SkeletonList />
  if (error) return <div className="banner" data-kind="error" role="alert">{error.message}</div>

  const items = data?.items ?? []

  return (
    <>
      <div className="page-head">
        <h1>My donations</h1>
        <p className="muted">{items.length} total</p>
      </div>

      {items.length === 0 ? (
        <div className="empty">
          <p>No donations yet.</p>
          <p><Link to="/donate">Post your first one</Link></p>
        </div>
      ) : (
        <div className="stack">
          {items.map((d) => <DonationRow key={d.id} d={d} />)}
        </div>
      )}
    </>
  )
}

function DonationRow({ d }) {
  const live = !['COMPLETED', 'EXPIRED'].includes(d.status)
  const urgent = live && isUrgent(d.expires_at)

  return (
    <Link to={`/donations/${d.id}`} className="card stack" style={{ textDecoration: 'none', color: 'inherit', gap: 8 }}>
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
        <span className="pill" data-urgent={urgent} style={{ alignSelf: 'flex-start' }}>
          {urgent ? 'Collect ' : 'Expires '}{relative(d.expires_at)}
        </span>
      )}
      {d.current_offer && (
        <div className="muted">Offered to {d.current_offer.recipient_name} · replies {relative(d.current_offer.expires_at)}</div>
      )}
    </Link>
  )
}

function SkeletonList() {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading donations">
      {[0, 1, 2].map((i) => <div key={i} className="skeleton" />)}
    </div>
  )
}
