import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client.js'
import { useMutation } from '../hooks/useApi.js'
import { Field, Segmented } from '../components/Field.jsx'
import { FOOD_TYPE_LABEL, toLocalInputValue } from '../lib/format.js'

const FOOD_TYPES = ['VEG', 'NON_VEG', 'VEGAN', 'CONTAINS_EGG', 'CONTAINS_DAIRY']
  .map((v) => ({ value: v, label: FOOD_TYPE_LABEL[v] }))

/** Quick presets — a mess supervisor should not have to operate a date picker. */
const DEADLINE_PRESETS = [
  { value: 120, label: '2 hours' },
  { value: 240, label: '4 hours' },
  { value: 360, label: '6 hours' },
]

const LOCALITIES = [
  'Thapar Institute, Patiala', 'Model Town, Patiala', 'Urban Estate, Patiala',
  'Leela Bhawan, Patiala', 'Tripuri, Patiala', 'Rajpura',
]

/**
 * Donor submission form.
 *
 * Design constraint, quoted from the proposal: "a donor's entire obligation
 * must fit in one short form on a phone." So:
 *   - six inputs, no multi-step wizard, no account setup mid-flow
 *   - food type and deadline are tap targets, not dropdowns or date pickers
 *   - the only free-text fields are the description and the optional note
 *   - nothing is asked for that the system can derive (geocoding is server-side)
 */
export function DonorNew() {
  const navigate = useNavigate()
  const { mutate, busy, error, fieldErrors } = useMutation(api.createDonation)

  const [foodType, setFoodType] = useState('VEG')
  const [description, setDescription] = useState('')
  const [servings, setServings] = useState('')
  const [locality, setLocality] = useState(LOCALITIES[0])
  const [presetMins, setPresetMins] = useState(240)
  const [customDeadline, setCustomDeadline] = useState('')
  const [notes, setNotes] = useState('')

  const expiresAt = customDeadline
    ? new Date(customDeadline).toISOString()
    : new Date(Date.now() + presetMins * 60000).toISOString()

  const onSubmit = async (e) => {
    e.preventDefault()
    const r = await mutate({
      food_type: foodType,
      food_description: description,
      servings: servings === '' ? NaN : Number(servings),
      expires_at: expiresAt,
      pickup_locality: locality,
      notes: notes || undefined,
    })
    if (r.ok) navigate(`/donations/${r.data.id}?new=1`)
  }

  return (
    <>
      <div className="page-head">
        <h1>Post surplus food</h1>
        <p className="muted">Takes under a minute. We find a nearby organisation for you.</p>
      </div>

      {error && !Object.keys(fieldErrors).length && (
        <div className="banner" data-kind="error" role="alert" style={{ marginBottom: 16 }}>{error.message}</div>
      )}

      <form className="stack-lg" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label id="ft-label">What kind of food?</label>
          <Segmented name="Food type" options={FOOD_TYPES} value={foodType} onChange={setFoodType} />
        </div>

        <Field label="What is it?" htmlFor="desc"
          hint="A short description is enough — e.g. rice, dal and vegetable curry"
          error={fieldErrors.food_description}>
          {(props) => (
            <input {...props} value={description} onChange={(e) => setDescription(e.target.value)}
              placeholder="Rice, dal, mixed vegetable curry" autoComplete="off" enterKeyHint="next" />
          )}
        </Field>

        <Field label="How many servings?" htmlFor="servings" error={fieldErrors.servings}>
          {(props) => (
            <input {...props} type="number" inputMode="numeric" min="1" step="1"
              value={servings} onChange={(e) => setServings(e.target.value)} placeholder="60" />
          )}
        </Field>

        <Field label="Where is it collected from?" htmlFor="locality" error={fieldErrors.pickup_locality}>
          {(props) => (
            <select {...props} value={locality} onChange={(e) => setLocality(e.target.value)}>
              {LOCALITIES.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          )}
        </Field>

        <div className="field" data-invalid={fieldErrors.expires_at ? 'true' : 'false'}>
          <label>Collect within</label>
          <span className="hint">After this deadline the food is counted as wasted.</span>
          <Segmented name="Collection window"
            options={DEADLINE_PRESETS.map((p) => ({ value: String(p.value), label: p.label }))}
            value={customDeadline ? '' : String(presetMins)}
            onChange={(v) => { setPresetMins(Number(v)); setCustomDeadline('') }} />
          <details style={{ marginTop: 4 }}>
            <summary className="hint" style={{ cursor: 'pointer' }}>Pick an exact time instead</summary>
            <input type="datetime-local" style={{ marginTop: 8 }}
              min={toLocalInputValue(Date.now())}
              value={customDeadline} onChange={(e) => setCustomDeadline(e.target.value)} />
          </details>
          {fieldErrors.expires_at && <span className="field-error" role="alert">{fieldErrors.expires_at}</span>}
        </div>

        <Field label="Anything the collector should know?" htmlFor="notes"
          hint="Optional — gate number, who to ask for, containers needed">
          {(props) => (
            <textarea {...props} value={notes} onChange={(e) => setNotes(e.target.value)}
              placeholder="Ask for the mess supervisor at gate 2" />
          )}
        </Field>

        <button type="submit" className="btn-primary btn-block" disabled={busy}>
          {busy ? 'Posting…' : 'Post donation'}
        </button>
        <p className="hint" style={{ textAlign: 'center' }}>
          Your phone number stays hidden until an organisation accepts.
        </p>
      </form>
    </>
  )
}
