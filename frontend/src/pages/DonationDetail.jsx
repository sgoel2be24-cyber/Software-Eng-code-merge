import { useState } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import { api } from '../api/client.js'
import { useApi, useMutation, useTicker } from '../hooks/useApi.js'
import { useSession } from '../context/Session.jsx'
import { StatusTimeline } from '../components/StatusTimeline.jsx'
import { ClarityRating } from '../components/ClarityRating.jsx'
import { STATUS_LABEL, FOOD_TYPE_LABEL, dateTimeOf, relative, isUrgent } from '../lib/format.js'

/**
 * One donation, seen from whichever side the viewer is on.
 *
 * The handover is deliberately two-sided: the collecting organisation holds the
 * pickup code, reads it out on arrival, and the donor types it in to confirm
 * the food actually changed hands. Neither party can advance the donation
 * alone, which is the whole point of the code — so this screen shows the code
 * to the recipient and the verification field to the donor, never both to the
 * same person.
 */
export function DonationDetail() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const justCreated = params.get('new') === '1'
  const { session } = useSession()
  const role = session?.role ?? 'donor'

  const donation = useApi(() => api.getDonation(id), [id])
  const events = useApi(() => api.getEvents(id), [id])
  useTicker(30000)

  const { mutate: transition, busy, error: txError } = useMutation(
    (to, extra) => api.transition(id, to, extra)
  )
  const [code, setCode] = useState('')

  if (donation.loading) return <div className="skeleton" style={{ height: 240 }} aria-busy="true" />
  if (donation.error) return <div className="banner" data-kind="error" role="alert">{donation.error.message}</div>

  const d = donation.data
  const refresh = () => { donation.reload(); events.reload() }
  const act = async (to, extra) => { const r = await transition(to, extra); if (r.ok) refresh() }

  const isDonor = role === 'donor'
  const isRecipient = role === 'recipient'
  const backTo = isRecipient ? '/collections' : '/donations'

  return (
    <>
      {justCreated && (
        <div className="banner" data-kind="ok" style={{ marginBottom: 16 }}>
          Posted. We are looking for a nearby organisation now.
        </div>
      )}

      <div className="page-head">
        <div className="spread">
          <h1>{d.servings} servings</h1>
          <span className="pill" data-status={d.status}>{STATUS_LABEL[d.status]}</span>
        </div>
        <p className="muted">{d.food_description}</p>
      </div>

      <div className="stack-lg">
        <section className="card stack">
          <h2>Details</h2>
          <Row label="Food type" value={FOOD_TYPE_LABEL[d.food_type]} />
          <Row label="Collect from" value={d.pickup_locality} />
          <Row label="Deadline" value={`${dateTimeOf(d.expires_at)} · ${relative(d.expires_at)}`}
            urgent={isUrgent(d.expires_at) && !['COMPLETED', 'EXPIRED'].includes(d.status)} />
          <Row label="Posted" value={dateTimeOf(d.created_at)} />
          {d.notes && <Row label="Note" value={d.notes} />}
          {!isDonor && (
            <Row label="Donor" value={d.donor.phone ? `${d.donor.name} · ${d.donor.phone}` : d.donor.name} />
          )}
          {isDonor && (
            <Row label="Your contact"
              value={d.donor.phone ? `Shared with the collecting organisation` : 'Shared once an organisation accepts'} />
          )}
        </section>

        {d.match_state === 'WAITLISTED' && isDonor && (
          <div className="banner" data-kind="error">
            No organisation nearby can take this right now. It stays listed and we keep retrying
            until the deadline.
          </div>
        )}

        {d.current_offer && isDonor && (
          <section className="card stack">
            <h2>Waiting on a reply</h2>
            <p className="muted">
              Offered to <strong>{d.current_offer.recipient_name}</strong>. If they do not reply {relative(d.current_offer.expires_at)},
              it goes to the next best organisation automatically.
            </p>
          </section>
        )}

        {/* The collecting organisation holds the code. */}
        {isRecipient && d.pickup_code && d.status === 'ACCEPTED' && (
          <section className="card stack">
            <h2>Your pickup code</h2>
            <p className="muted">Read this out to the donor when you arrive. They confirm the handover.</p>
            <div className="code">{d.pickup_code}</div>
          </section>
        )}

        <section className="card stack">
          <h2>Status</h2>
          <StatusTimeline status={d.status} events={events.data?.items ?? []} />
        </section>

        {txError && <div className="banner" data-kind="error" role="alert">{txError.message}</div>}

        {/* The donor verifies it. */}
        {isDonor && d.status === 'ACCEPTED' && (
          <section className="card stack">
            <h2>Confirm handover</h2>
            <p className="muted">Enter the code the collector reads out to you.</p>
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="6-character code" maxLength={6} aria-label="Pickup code"
              autoComplete="off" autoCapitalize="characters"
              style={{ fontFamily: 'var(--font-mono)', letterSpacing: '.18em', textTransform: 'uppercase' }} />
            <button className="btn-primary btn-block" disabled={busy || code.length < 6}
              onClick={() => act('PICKED_UP', { pickup_code: code })}>
              {busy ? 'Confirming…' : 'Confirm pickup'}
            </button>
          </section>
        )}

        {/* Receipt is confirmed by whoever received the food. */}
        {isRecipient && d.status === 'PICKED_UP' && (
          <button className="btn-primary btn-block" disabled={busy} onClick={() => act('COMPLETED')}>
            {busy ? 'Saving…' : 'Confirm we received it'}
          </button>
        )}

        {isDonor && d.status === 'PICKED_UP' && (
          <div className="banner" data-kind="ok">
            Handed over. Waiting for the organisation to confirm receipt.
          </div>
        )}

        {d.status === 'COMPLETED' && (isDonor || isRecipient) && (
          <section className="card"><ClarityRating donationId={d.id} role={role} /></section>
        )}

        <Link to={backTo} className="muted">← {isRecipient ? 'All collections' : 'All donations'}</Link>
      </div>
    </>
  )
}

function Row({ label, value, urgent }) {
  return (
    <div className="spread" style={{ alignItems: 'flex-start' }}>
      <span className="muted" style={{ flex: '0 0 40%' }}>{label}</span>
      <span style={{ textAlign: 'right', color: urgent ? 'var(--signal)' : undefined, fontWeight: urgent ? 600 : 400 }}>
        {value}
      </span>
    </div>
  )
}
