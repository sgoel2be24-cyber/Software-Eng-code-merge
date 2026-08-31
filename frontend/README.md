# FoodBridge — Frontend

React client for donors, recipient organisations and administrators.
Person A deliverable (UCS503P, Team 3).

## Run it

```bash
npm install
npm run dev
```

Opens on http://localhost:5173. **No backend is required** — see below.

## Mock mode

`VITE_API_MODE` in `.env` selects where API calls go:

| value | behaviour |
|---|---|
| `mock` (default) | Served by `src/api/mock/`. Fixture data, a simulated matcher, ~350 ms of fake latency. Runs entirely in the browser. |
| `live` | Real `fetch` to `/api/*`, proxied to the Express server (`VITE_API_PROXY`, default `http://localhost:4000`). |

Mock mode exists so the UI can be built, demoed and usability-tested before the
Express API and the Python matching service are ready. Every mock endpoint
mirrors [`../API_CONTRACT.md`](../API_CONTRACT.md) exactly. Switching to `live`
is a one-line `.env` change — no component code changes.

Mock state persists in `localStorage` under `fb.mockdb.v1`. To start over, clear
site data, or run `localStorage.removeItem('fb.mockdb.v1')` in the console.

## Layout

```
src/
  api/
    client.js        Single entry point for every network call
    mock/db.js       Fixture data + 3 weeks of seeded history for the dashboard
    mock/handlers.js Mock implementations of every documented endpoint
  components/        Shared UI: shell, timeline, notifications, form fields
  pages/             One file per screen
  hooks/useApi.js    loading/error/data and mutation state
  lib/format.js      Every user-facing date and number goes through here
  styles.css         Design tokens; light and dark
```

## Screens

| Route | What it is |
|---|---|
| `/donate` | Donor submission form |
| `/donations` | Donor's own listings |
| `/donations/:id` | Status timeline, pickup code, handover confirmation |
| `/offers` | Recipient's offer inbox — accept / decline |
| `/register` | Recipient organisation registration |
| `/dashboard` | Admin impact metrics |

## Design constraints

These come from the project proposal and are requirements, not preferences:

- **A donor's entire obligation fits in one short form on a phone.** Six inputs,
  no wizard. Food type and collection window are tap targets rather than
  dropdowns or date pickers. Everything is mobile-first with 44 px touch targets.
- **Low-to-mid range devices.** The charting library is roughly two-thirds of the
  bundle, so `/dashboard` is lazily loaded and the donor path stays at ~68 kB
  gzipped.
- **Contact details are disclosed only after a confirmed match.** The UI shows a
  placeholder until `status === 'ACCEPTED'`; the server enforces it.
- **Every offer can be explained.** The inbox renders the matcher's four score
  components in plain language.

## Metric owned here

`POST /api/feedback/clarity` backs the proposal's "user clarity" secondary
metric — donor- and recipient-reported clarity of the status timeline, 1–5,
collected after a donation completes and surfaced on the dashboard as
`clarity_score_mean`.

## Notes

- The matcher in `mock/handlers.js` is a **UI stand-in only**. Real scoring, weight
  tuning and the Hungarian upgrade belong to the Python matching service.
- Metrics are never derived in the browser. The dashboard renders what the API
  returns so the number on screen equals the number in the report.
