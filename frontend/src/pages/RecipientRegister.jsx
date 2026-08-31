import { useState } from 'react'
import { api } from '../api/client.js'
import { useMutation } from '../hooks/useApi.js'
import { Field, Segmented } from '../components/Field.jsx'
import { FOOD_TYPE_LABEL } from '../lib/format.js'

const FOOD_TYPES = ['VEG', 'NON_VEG', 'VEGAN', 'CONTAINS_EGG', 'CONTAINS_DAIRY']
  .map((v) => ({ value: v, label: FOOD_TYPE_LABEL[v] }))

/**
 * Recipient organisation registration.
 *
 * Unlike the donor form this one is deliberately longer — it is filled in once,
 * at a desk, and every field here is a hard constraint the matcher filters on.
 * Getting these wrong means bad matches forever, so each field says plainly
 * what it will be used for.
 */
export function RecipientRegister() {
  const { mutate, busy, error, fieldErrors } = useMutation(api.registerRecipient)
  const [done, setDone] = useState(null)

  const [f, setF] = useState({
    org_name: '', contact_name: '', phone: '', locality: 'Model Town, Patiala',
    service_radius_km: 8, daily_capacity_servings: '', accepts_food_types: ['VEG'],
    has_refrigeration: false,
  })
  const set = (k) => (v) => setF((prev) => ({ ...prev, [k]: v }))

  const onSubmit = async (e) => {
    e.preventDefault()
    const r = await mutate({
      ...f,
      service_radius_km: Number(f.service_radius_km),
      daily_capacity_servings: f.daily_capacity_servings === '' ? NaN : Number(f.daily_capacity_servings),
    })
    if (r.ok) setDone(r.data)
  }

  if (done) {
    return (
      <div className="card stack">
        <h1>Registration received</h1>
        <p className="muted">
          <strong>{done.org_name}</strong> is registered and awaiting verification. An administrator
          reviews your documents before you start receiving offers — this usually takes a day.
        </p>
        <span className="pill" data-status="POSTED" style={{ alignSelf: 'flex-start' }}>
          {done.verification_status === 'PENDING' ? 'Verification pending' : done.verification_status}
        </span>
      </div>
    )
  }

  return (
    <>
      <div className="page-head">
        <h1>Register your organisation</h1>
        <p className="muted">We use these details to decide which donations to offer you.</p>
      </div>

      {error && !Object.keys(fieldErrors).length && (
        <div className="banner" data-kind="error" role="alert" style={{ marginBottom: 16 }}>{error.message}</div>
      )}

      <form className="stack-lg" onSubmit={onSubmit} noValidate>
        <Field label="Organisation name" htmlFor="org" error={fieldErrors.org_name}>
          {(p) => <input {...p} value={f.org_name} onChange={(e) => set('org_name')(e.target.value)} placeholder="Seva Sadan Shelter" />}
        </Field>

        <Field label="Contact person" htmlFor="contact">
          {(p) => <input {...p} value={f.contact_name} onChange={(e) => set('contact_name')(e.target.value)} autoComplete="name" />}
        </Field>

        <Field label="Phone" htmlFor="phone" hint="Shared with a donor only after you accept a donation.">
          {(p) => <input {...p} type="tel" inputMode="tel" value={f.phone} onChange={(e) => set('phone')(e.target.value)} autoComplete="tel" />}
        </Field>

        <Field label="Where are you based?" htmlFor="locality" error={fieldErrors.locality}>
          {(p) => <input {...p} value={f.locality} onChange={(e) => set('locality')(e.target.value)} />}
        </Field>

        <Field label="How far will you travel?" htmlFor="radius"
          hint="Donations outside this radius are never offered to you."
          error={fieldErrors.service_radius_km}>
          {(p) => (
            <div className="row">
              <input {...p} type="range" min="1" max="25" step="1" style={{ flex: 1 }}
                value={f.service_radius_km} onChange={(e) => set('service_radius_km')(e.target.value)} />
              <output style={{ minWidth: 56, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                {f.service_radius_km} km
              </output>
            </div>
          )}
        </Field>

        <Field label="Servings you can take per day" htmlFor="capacity"
          hint="We stop offering once your remaining capacity is smaller than the donation."
          error={fieldErrors.daily_capacity_servings}>
          {(p) => (
            <input {...p} type="number" inputMode="numeric" min="1" step="1"
              value={f.daily_capacity_servings} onChange={(e) => set('daily_capacity_servings')(e.target.value)}
              placeholder="120" />
          )}
        </Field>

        <div className="field" data-invalid={fieldErrors.accepts_food_types ? 'true' : 'false'}>
          <label>What food can you accept?</label>
          <span className="hint">Select every type you can serve.</span>
          <Segmented name="Accepted food types" multiple options={FOOD_TYPES}
            value={f.accepts_food_types} onChange={set('accepts_food_types')} />
          {fieldErrors.accepts_food_types && <span className="field-error" role="alert">{fieldErrors.accepts_food_types}</span>}
        </div>

        <label className="check">
          <input type="checkbox" checked={f.has_refrigeration}
            onChange={(e) => set('has_refrigeration')(e.target.checked)} />
          <span>We have refrigeration on site</span>
        </label>

        <button type="submit" className="btn-primary btn-block" disabled={busy}>
          {busy ? 'Submitting…' : 'Register organisation'}
        </button>
        <p className="hint" style={{ textAlign: 'center' }}>
          An administrator verifies every organisation before it can receive food.
        </p>
      </form>
    </>
  )
}
