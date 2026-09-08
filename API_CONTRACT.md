# FoodBridge — Frontend/Backend API Contract

**Status:** v0.2 — proposed by Person A (frontend), pending sign-off by Person B (API).
**Owner:** Hardik Pajiala (1024030119)
**Consumers:** React frontend (`code/frontend`), Express API (`code/backend`).

This document is the single source of truth for the HTTP boundary between the
React client and the Express API. The frontend ships a mock implementation of
every endpoint below (`code/frontend/src/api/mock/`), so UI work never blocks on
the backend. When an endpoint goes live, flip `VITE_API_MODE=live` and the same
call signatures hit the real server.

**Rule:** if the shape below changes, it changes *here first*, in a PR, and both
sides update together. Do not change a payload shape in code and tell the other
person afterwards.

---

## 0. Conventions

- Base path: `/api`
- All request and response bodies are JSON (`Content-Type: application/json`).
- All timestamps are ISO-8601 UTC strings, e.g. `2026-09-01T14:32:05.000Z`.
  The client formats for display; the server never sends pre-formatted dates.
- All IDs are opaque strings. The frontend never parses or generates them.
- Distances are kilometres (float). Quantities are whole servings (integer).
- Auth: `Authorization: Bearer <token>` on every request except `POST /api/auth/*`.

### Error envelope

Every non-2xx response uses this shape. The UI renders `message` directly to the
user, so it must be human-readable and safe to display.

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Expiry deadline must be in the future.",
    "fields": { "expires_at": "must be in the future" }
  }
}
```

`fields` is optional and maps form field names to per-field errors. The donor
form renders these inline next to the offending input.

| code | HTTP | meaning |
|---|---|---|
| `VALIDATION_FAILED` | 400 | Body failed validation; see `fields`. |
| `UNAUTHENTICATED` | 401 | Missing/expired token. Client redirects to login. |
| `FORBIDDEN` | 403 | Authenticated but wrong role or not the owner. |
| `NOT_FOUND` | 404 | Unknown ID. |
| `INVALID_TRANSITION` | 409 | Status change not legal from current state. |
| `OFFER_EXPIRED` | 409 | Accept/decline arrived after the response window. |
| `NO_ELIGIBLE_RECIPIENT` | 200 | *Not an error.* Donation stays `POSTED`, `match_state: "WAITLISTED"`. |

---

## 1. Enumerations

These strings are shared vocabulary. The frontend switches on them directly, so
they are case-sensitive and must not be renamed without updating both sides.

```
DonationStatus  = POSTED | MATCHED | ACCEPTED | PICKED_UP | COMPLETED | EXPIRED
OfferResponse   = PENDING | ACCEPTED | DECLINED | TIMEOUT
Verification    = PENDING | APPROVED | REJECTED
FoodType        = VEG | NON_VEG | VEGAN | CONTAINS_EGG | CONTAINS_DAIRY
Role            = donor | recipient | admin
```

### Legal status transitions

The UI only ever offers buttons for transitions that are legal from the current
state. The server must still enforce this — the client is not a security
boundary.

```
POSTED    -> MATCHED    (system, on offer creation)
POSTED    -> EXPIRED    (system, on deadline)
MATCHED   -> ACCEPTED   (recipient accepts)
MATCHED   -> POSTED     (recipient declines or times out -> re-match)
MATCHED   -> EXPIRED    (system, on deadline)
ACCEPTED  -> PICKED_UP  (DONOR only, with the pickup code)
ACCEPTED  -> EXPIRED    (system, on deadline)
PICKED_UP -> COMPLETED  (RECIPIENT only)
```

### The handover is two-sided, and the server must enforce it

`PICKED_UP` may be written **only by the donor**, and `COMPLETED` **only by the
matched recipient**. Neither party can drive both ends.

This is not cosmetic. The collecting organisation holds the pickup code and reads
it out on arrival; the donor types it in to confirm the food physically changed
hands. If either side could perform both transitions — or if the donor were sent
the code — the code would prove nothing and the two timestamps would stop being
independent evidence.

The frontend hides the controls that do not apply to the current role, but the
client is not a security boundary. **Person B: enforce both rules server-side.**
`403 FORBIDDEN` on violation.

### Field visibility

| Field | Donor | Matched recipient | Admin |
|---|---|---|---|
| `pickup_code` | **never** (`null`) | after `ACCEPTED` | yes |
| `donor.phone` | own | after `ACCEPTED` | yes |
| recipient contact | after `ACCEPTED` | own | yes |

### Collection scoping

`GET /api/donations` and `GET /api/offers` are scoped to the caller and must be
filtered server-side, not in the browser:

- **donor** — donations they posted
- **recipient** — donations matched to their organisation; offers made to their
  organisation
- **admin** — everything

A recipient must not be able to read, accept or decline an offer directed at a
different organisation.

---

## 2. Resources

### 2.1 Donation

```json
{
  "id": "dn_8f3a21",
  "donor": { "id": "u_11", "name": "Hostel J Mess", "phone": null },
  "food_type": "VEG",
  "food_description": "Rice, dal, mixed vegetable curry",
  "servings": 60,
  "expires_at": "2026-09-01T17:30:00.000Z",
  "pickup_locality": "Thapar Institute, Patiala",
  "pickup_lat": 30.3548,
  "pickup_lng": 76.3626,
  "status": "MATCHED",
  "match_state": "OFFERED",
  "created_at": "2026-09-01T13:05:00.000Z",
  "photo_url": null,
  "notes": "Ask for the mess supervisor at gate 2.",
  "current_offer": { "recipient_name": "Seva Sadan", "expires_at": "2026-09-01T13:20:00.000Z" },
  "pickup_code": null
}
```

`phone` is `null` until the donation reaches `ACCEPTED` — the proposal commits to
disclosing contact details only after a confirmed match. The frontend relies on
this and shows a "revealed after match" placeholder.

`pickup_code` is `null` until `ACCEPTED`, then a 6-character string.

`match_state` is `UNMATCHED | OFFERED | WAITLISTED | ASSIGNED` and drives the
timeline's sub-caption. It is derived server-side; the client never computes it.

### 2.2 StatusEvent (timeline)

```json
{ "id": "ev_1", "from_status": "POSTED", "to_status": "MATCHED",
  "at": "2026-09-01T13:07:12.000Z", "actor": "system", "note": "Offered to Seva Sadan" }
```

### 2.3 Offer (recipient inbox)

```json
{
  "id": "of_44",
  "donation": { "...abbreviated Donation..." },
  "rank": 1,
  "score": 0.8123,
  "score_components": { "proximity": 0.91, "urgency": 0.74, "capacity_fit": 1.0, "fairness": 0.62 },
  "distance_km": 2.4,
  "offered_at": "2026-09-01T13:07:12.000Z",
  "responds_by": "2026-09-01T13:22:12.000Z",
  "response": "PENDING"
}
```

`score_components` is displayed to the recipient as a plain-language "why you?"
explanation. The proposal requires every offer to store its component values so
allocations can be explained after the fact — this field is how that reaches a
human. **Person B: please include it even in the greedy iteration.**

### 2.4 Recipient

```json
{
  "id": "rc_7", "org_name": "Seva Sadan", "contact_name": "R. Kaur",
  "phone": "+91XXXXXXXXXX", "locality": "Model Town, Patiala",
  "service_radius_km": 8, "daily_capacity_servings": 120,
  "accepts_food_types": ["VEG", "CONTAINS_DAIRY"], "has_refrigeration": false,
  "verification_status": "APPROVED", "trust_score": 0.92,
  "servings_used_today": 40
}
```

### 2.5 Notification

```json
{ "id": "nt_9", "type": "OFFER_RECEIVED", "title": "New offer: 60 veg servings",
  "body": "2.4 km away, collect before 5:30 PM", "donation_id": "dn_8f3a21",
  "created_at": "...", "read_at": null }
```

`type` is one of `OFFER_RECEIVED | OFFER_ACCEPTED | OFFER_DECLINED |
PICKUP_CONFIRMED | DONATION_COMPLETED | DONATION_EXPIRED | VERIFICATION_UPDATED`.
The client picks the icon and colour from `type`; the server never sends styling.

---

## 3. Endpoints

### Session

| Method | Path | Body | Returns |
|---|---|---|---|
| `GET` | `/api/session` | — | `200` `{id, name, role, recipient_id}` |

The role is derived from the authenticated principal. It is **not** settable by
the client. (The frontend's mock exposes a `POST /api/session/role` switcher so
one browser can walk both sides of a handover during development; that route
must not exist in the real API.)

### Donations

| Method | Path | Body | Returns |
|---|---|---|---|
| `POST` | `/api/donations` | `{food_type, food_description, servings, expires_at, pickup_locality, notes?}` | `201` `Donation` |
| `GET` | `/api/donations` | — | `200` `{ items: Donation[] }` (scoped to caller) |
| `GET` | `/api/donations/:id` | — | `200` `Donation` |
| `GET` | `/api/donations/:id/events` | — | `200` `{ items: StatusEvent[] }` (ascending by `at`) |
| `POST` | `/api/donations/:id/transitions` | `{to, pickup_code?}` | `200` `Donation` |
| `POST` | `/api/donations/:id/cancel` | `{reason}` | `200` `Donation` |

`POST /api/donations` performs geocoding server-side. The client sends only the
free-text `pickup_locality`; it never calls a geocoder. If geocoding fails the
server returns `VALIDATION_FAILED` with `fields.pickup_locality`.

### Offers

| Method | Path | Body | Returns |
|---|---|---|---|
| `GET` | `/api/offers?status=PENDING` | — | `200` `{ items: Offer[] }` |
| `POST` | `/api/offers/:id/accept` | — | `200` `{ offer, donation }` |
| `POST` | `/api/offers/:id/decline` | `{reason?}` | `200` `{ offer, donation }` |

### Recipients

| Method | Path | Body | Returns |
|---|---|---|---|
| `POST` | `/api/recipients` | registration fields | `201` `Recipient` (`verification_status: "PENDING"`) |
| `GET` | `/api/recipients/me` | — | `200` `Recipient` |
| `PATCH` | `/api/recipients/me` | partial | `200` `Recipient` |

### Notifications

| Method | Path | Returns |
|---|---|---|
| `GET` | `/api/notifications` | `200` `{ items: Notification[], unread: number }` |
| `POST` | `/api/notifications/:id/read` | `200` `Notification` |
| `POST` | `/api/notifications/read-all` | `200` `{ unread: 0 }` |

Polled every 20s while a session is open. If a websocket/SSE channel is added
later, the polling client stays valid — do not remove this endpoint.

### Metrics (admin dashboard)

| Method | Path | Returns |
|---|---|---|
| `GET` | `/api/metrics/summary` | see below |
| `GET` | `/api/metrics/ttm?bucket=day&from=&to=` | `{ items: [{ bucket, median_ttm_minutes, n }] }` |

```json
{
  "servings_redistributed": 1840,
  "donations_total": 52,
  "donations_completed": 41,
  "donations_expired": 6,
  "rescue_rate": 0.788,
  "median_ttm_minutes": 17.5,
  "offer_acceptance_rate": 0.71,
  "mean_distance_km": 3.2,
  "clarity_score_mean": 4.3
}
```

These field names map 1:1 onto the evaluation criteria in the proposal
(§ Evaluation Criterion). `median_ttm_minutes` is the primary metric and is
computed from `donations.created_at` vs the first accepted offer's
`responded_at` — **server-side only**, never derived in the browser, so that the
number on the dashboard is the same number quoted in the report.

### Feedback (frontend-owned metric)

| Method | Path | Body | Returns |
|---|---|---|---|
| `POST` | `/api/feedback/clarity` | `{donation_id, role, score, comment?}` | `201` `{ok: true}` |

`score` is an integer 1–5. This backs the "user clarity" secondary metric.
Collected by the frontend after a donation reaches `COMPLETED`.

---

## 4. Open questions for Person B

1. Response window length for an offer — the mock assumes **15 minutes**. Confirm.
2. Does `GET /api/donations` need pagination in iteration 1, or is a bare list
   acceptable until the pilot? The mock returns a bare list.
3. Who writes the `EXPIRED` transition — a cron/interval job in Express, or is it
   computed lazily on read? This changes whether the UI must handle a donation
   whose `expires_at` has passed but whose `status` is still `POSTED`. The mock
   currently handles that defensively; I would prefer the server to be authoritative.

## Changelog

- **v0.2** (2026-09-01) — added the session resource; specified collection
  scoping, field visibility and the two-sided handover rule after building the
  recipient's side of the flow surfaced that none of them were pinned down.
- **v0.1** (2026-09-01) — initial draft from the UI's actual data needs.
