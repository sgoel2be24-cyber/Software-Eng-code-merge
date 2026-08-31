import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts'
import { api } from '../api/client.js'
import { useApi } from '../hooks/useApi.js'
import { pct, num } from '../lib/format.js'

/** The proposal's stated target: median time-to-match at or under 20 minutes. */
const TTM_TARGET_MIN = 20

/**
 * Admin / impact dashboard.
 *
 * Every number here maps to a metric named in the proposal's evaluation
 * section, and all of them are computed server-side from database timestamps —
 * the browser never derives a metric, so the figure on this screen is the same
 * figure quoted in the report.
 *
 * Charts are single-series on purpose. Two measures of different scale get two
 * charts rather than a second y-axis.
 */
export function AdminDashboard() {
  const summary = useApi(() => api.metricsSummary(), [])
  const ttm = useApi(() => api.metricsTtm(), [])

  if (summary.loading) return <div className="skeleton" style={{ height: 300 }} aria-busy="true" />
  if (summary.error) return <div className="banner" data-kind="error" role="alert">{summary.error.message}</div>

  const s = summary.data
  const series = (ttm.data?.items ?? []).map((d) => ({
    ...d,
    label: new Date(d.bucket).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
  }))

  return (
    <>
      <div className="page-head">
        <h1>Impact</h1>
        <p className="muted">Measured from system timestamps, not self-report.</p>
      </div>

      <div className="stack-lg">
        <section className="kpis">
          <Kpi label="Servings redistributed" value={s.servings_redistributed} />
          <Kpi label="Median time to match"
            value={num(s.median_ttm_minutes, ' min')}
            note={`Target ≤ ${TTM_TARGET_MIN} min`}
            target={s.median_ttm_minutes == null ? undefined : s.median_ttm_minutes <= TTM_TARGET_MIN ? 'hit' : 'miss'} />
          <Kpi label="Rescue rate" value={pct(s.rescue_rate)}
            note={`${s.donations_completed} of ${s.donations_total} completed`} />
          <Kpi label="Lost to expiry" value={s.donations_expired}
            note="Counted against the system" />
        </section>

        <section className="card stack">
          <div>
            <h2>Median time to match</h2>
            <p className="muted">Minutes from posting to an accepted offer, per day.</p>
          </div>
          {series.length === 0 ? (
            <p className="empty">No matched donations yet.</p>
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={220} minWidth={280}>
                <LineChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: -18 }}>
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="var(--ink-muted)" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--ink-muted)" fontSize={12} tickLine={false} axisLine={false} width={44} />
                  <ReferenceLine y={TTM_TARGET_MIN} stroke="var(--signal)" strokeDasharray="4 4"
                    label={{ value: `target ${TTM_TARGET_MIN} min`, position: 'insideTopRight',
                             fontSize: 11, fill: 'var(--signal)', dy: -4 }} />
                  <Tooltip content={<Card unit=" min" nameLabel="Median" />} cursor={{ stroke: 'var(--line)' }} />
                  <Line type="monotone" dataKey="median_ttm_minutes" stroke="var(--accent)" strokeWidth={2}
                    dot={{ r: 4, fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 2 }}
                    activeDot={{ r: 6, stroke: 'var(--surface)', strokeWidth: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card stack">
          <div>
            <h2>Donations matched per day</h2>
            <p className="muted">How many reached an accepted match each day.</p>
          </div>
          {series.length === 0 ? (
            <p className="empty">Nothing matched yet.</p>
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={200} minWidth={280}>
                <BarChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: -18 }}>
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="var(--ink-muted)" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--ink-muted)" fontSize={12} tickLine={false} axisLine={false} width={44} allowDecimals={false} />
                  <Tooltip content={<Card nameLabel="Matched" />} cursor={{ fill: 'var(--surface-2)' }} />
                  <Bar dataKey="n" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card stack">
          <h2>Allocation quality</h2>
          <p className="muted">
            These evaluate the matching logic rather than the workflow. A low acceptance
            rate means the scoring function is ranking poorly and needs re-weighting.
          </p>
          <Line2 label="First-offer acceptance rate" value={pct(s.offer_acceptance_rate)} />
          <Line2 label="Mean donor-to-recipient distance" value={num(s.mean_distance_km, ' km')} />
          <Line2 label="Status clarity (1–5, user reported)" value={num(s.clarity_score_mean)} />
        </section>
      </div>
    </>
  )
}

function Kpi({ label, value, note, target }) {
  return (
    <div className="kpi" data-target={target}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {note && <div className="kpi-note">{note}</div>}
    </div>
  )
}

function Line2({ label, value }) {
  return (
    <div className="spread">
      <span className="muted">{label}</span>
      <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</strong>
    </div>
  )
}

/** Tooltip styled from the same tokens as the rest of the page. */
function Card({ active, payload, label, unit = '', nameLabel }) {
  if (!active || !payload?.length) return null
  return (
    <div style={{
      background: 'var(--surface)', border: '1px solid var(--line)',
      borderRadius: 8, padding: '8px 10px', fontSize: '.8125rem',
      boxShadow: '0 4px 14px rgba(0,0,0,.12)',
    }}>
      <div className="muted">{label}</div>
      <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
        {nameLabel}: {payload[0].value}{unit}
      </strong>
    </div>
  )
}
