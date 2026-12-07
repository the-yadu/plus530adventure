# Design Spec: Book Now CRM Booking Flow, Test Fixes & Stage Alignment

**Date:** 2026-12-08  
**Scope:** `plus530adventure` (Astro SSG public site) & `plus530adventure-dashboard` (React CRM SPA + Hono Cloudflare Pages API)

---

## 1. Executive Summary & Goals

Currently, clicking **"Book Now"** or **"Book This Adventure"** on expedition pages (`/car-tours/[slug]`, `/motorcycle-tours/[slug]`) or **"Book This Batch"** on `/timeline` navigates to `/contact?adventure=<slug>&batch=<date>`, which still presents the legacy `"Send Us a Message"` email-style form with a Web3Forms hidden `access_key` fallback (`api.web3forms.com/submit`), requires a `Message` field, omits `group_size` and `vehicle_type`, and does not link `leads.batchId` in `POST /api/leads/public`.

Meanwhile:
1. `plus530adventure-dashboard` already implements the CRM pipeline, `adventure_batches` capacity tracking, and `LeadCard`/`LeadDetailsDrawer` badges (`preferredDate`, `groupSize`, `vehicleType`, `batchId`), plus an isolated Neon `stage` database branch (`br-nameless-credit-a1m0tpvy` / `ep-rapid-hat-a1s1pv9p-pooler`).
2. `plus530adventure-dashboard/src/pages/Overview.test.tsx` currently fails 1 test (`computes and displays KPI metrics accurately`) because a hardcoded `"2026-12-01T10:00:00Z"` fixture has passed relative to `2026-12-08`.
3. `plus530adventure-dashboard-stage` (`stage.dashboard.plus530adventure.com`) is running an outdated Nov 10 build (`efc46a8`) against a stage Neon branch that predates migration `0001_secret_bloodaxe.sql`, and `plus530adventure` has no dedicated Cloudflare Pages stage environment yet.

This spec defines:
1. A dedicated **Book Now → CRM Booking Flow** (`/book`) wired exclusively to `/api/leads/public` (zero Web3Forms email usage).
2. Backend extensions on `POST /api/leads/public` to persist `batchId`, `groupSize`, `vehicleType`, and optional booking notes cleanly in CRM.
3. Fixes for date-sensitive tests and full TDD test coverage.
4. A clean **Localhost → Stage DB/Env → Stage Cloudflare → Prod Cloudflare** workflow.

---

## 2. Architecture, Routing & Environment Matrix

```mermaid
flowchart LR
    Tour["Tour / Timeline Pages<br/>(Book Now / Book This Batch)"] -->|"/book?adventure=...&batch=..."| BookPage["/book (Astro SSG + Live Batch Fetch)"]
    BookPage -->|"GET /api/adventures/public"| API["Dashboard Hono API<br/>(functions/api/*)"]
    BookPage -->|"POST /api/leads/public (CRM only)"| API
    API --> Neon[("Neon PostgreSQL<br/>(leads + adventure_batches)")]
    API --> CRM["CRM Kanban & Drawer<br/>(plus530adventure-dashboard)"]
```

### 2.1 Public Website Routing & CTA Separation
- **All booking CTAs target `/book`**:
  - `src/pages/car-tours/[slug].astro`: update **"Book Now"** and **"Book This Adventure"** `href` from `/contact?adventure=...` to `/book?adventure=${adventure.slug}${upcomingBatchDates.length > 0 ? `&batch=${encodeURIComponent(upcomingBatchDates[0])}` : ''}`.
  - `src/pages/motorcycle-tours/[slug].astro`: same update for **"Book Now"** and **"Book This Adventure"**.
  - `src/pages/timeline.astro`: update **"Book This Batch"** `href` from `/contact?adventure=...` to `/book?adventure=${item.adventure.slug}&batch=${encodeURIComponent(item.dateStr)}`.
- **Dedicated Booking Page (`src/pages/book.astro`)**:
  - Owns expedition booking intake and submits exclusively to `${PUBLIC_DASHBOARD_API_URL}/api/leads/public`.
  - Does **not** include Web3Forms `access_key` or call `api.web3forms.com/submit`.
- **General Inquiries (`src/pages/contact.astro`)**:
  - Kept strictly for general questions, custom itinerary requests, and Cashfree compliance checks (`scripts/verify-agentic.js` verifies `dist/contact/index.html` retains phone and address text).

### 2.2 Environment Matrix (Localhost → Stage → Production)

| Environment | Website (`plus530adventure`) | Dashboard & API (`plus530adventure-dashboard`) | Neon DB Branch |
| :--- | :--- | :--- | :--- |
| **Localhost** | `http://localhost:4321` (`PUBLIC_DASHBOARD_API_URL=http://localhost:8788` in gitignored `.env.development.local`) | `http://localhost:8788` (`wrangler pages dev` reading gitignored `.dev.vars` + `.env` pointed at Stage DB) | `stage` (`ep-rapid-hat-a1s1pv9p-pooler`) |
| **Stage Cloudflare** | New Pages project `plus530adventure-stage` (`plus530adventure-stage.pages.dev`, plus `stage.plus530adventure.com` if DNS permissions allow), built with `PUBLIC_DASHBOARD_API_URL=https://stage.dashboard.plus530adventure.com` | `plus530adventure-dashboard-stage` (`stage.dashboard.plus530adventure.com`) synced to `main` + `0001_secret_bloodaxe.sql` migrated & seeded | `stage` (`ep-rapid-hat-a1s1pv9p-pooler`) |
| **Prod Cloudflare** | `plus530adventure` (`plus530adventure.com`) built with `PUBLIC_DASHBOARD_API_URL=https://dashboard.plus530adventure.com` | `plus530adventure-dashboard` (`dashboard.plus530adventure.com`) | `production` (`ep-odd-resonance-a1slip7g-pooler`) |

- `isAllowedOrigin` in `plus530adventure-dashboard/functions/api/[[route]].ts` already permits `localhost`, `127.0.0.1`, `plus530adventure.com`, `*.plus530adventure.com`, and `*.pages.dev`.
- `.dev.vars` is added to `plus530adventure-dashboard/.gitignore` alongside existing `.env*` rules so local Stage secrets are never committed.
- Stage and Prod builds pass `PUBLIC_DASHBOARD_API_URL` explicitly in build commands, and `.env` in `plus530adventure` sets `PUBLIC_DASHBOARD_API_URL=https://dashboard.plus530adventure.com` as the production default rather than `.pages.dev`.

---

## 3. Booking UX (`/book`) & Public API Contract

### 3.1 Dedicated `/book` Experience (`plus530adventure/src/pages/book.astro` + `src/utils/booking.ts`)
- **Static + Live Availability Hydration**:
  - Builds initial expedition list from `getPublishedAdventures()` at SSG time.
  - On page mount, fetches `GET ${PUBLIC_DASHBOARD_API_URL}/api/adventures/public` (with a 4s timeout) to refresh departure batches (`id`, `displayLabel`, `startDate`, `status`, `seatsTotal`, `seatsBooked`), falling back gracefully to build-time batch dates if the live fetch fails.
  - Filters out `completed` and `cancelled` batches (and past batches based on `startDate` / `displayLabel`).
  - Renders each remaining batch with availability metadata: e.g. `15th Dec 2026 — 6 seats left` (or `Filling Fast · 2 seats left`), disabling `sold_out` options so visitors cannot submit them.
  - If an expedition has no scheduled open batches, exposes a `"Flexible / Custom Date"` mode with an optional preferred date text input.
- **URL Pre-selection**:
  - Reads `?adventure=<slug>&batch=<label-or-id>` from `window.location.search`.
  - Pre-selects matching expedition and matching batch (matching by `batch.id`, `batch.displayLabel`, or `batch.startDate`).
- **Form Fields**:
  1. **Expedition** (`adventure_slug`) — select dropdown with `"Custom / Flexible Expedition"` option.
  2. **Departure Batch** (`batch_id` + `batch_date`) — select populated from selected expedition's live/static batches, or optional `preferred_date` input when no batch exists.
  3. **Group Size** (`group_size`) — integer input (`min="1"`, `max="20"`, default `1`).
  4. **Vehicle Preference** (`vehicle_type`) — select with exact CRM enum values: `'Own 4x4'`, `'Rented 4x4'`, `'Motorcycle'`, `'Passenger'` (defaults to `'Motorcycle'` when a `motorcycle` expedition is selected, `'Own 4x4'` when a `car` expedition is selected).
  5. **Full Name** (`name`, required), **Email** (`email`, required), **Phone / WhatsApp** (`phone`, required).
  6. **Special Requests / Notes** (`message`, **optional**).
  7. Hidden anti-spam `botcheck` honeypot checkbox (silent simulated confirmation if checked).
- **CRM-Only Submission & Feedback**:
  - Submits JSON to `POST ${PUBLIC_DASHBOARD_API_URL}/api/leads/public`:
    ```json
    {
      "name": "...",
      "email": "...",
      "phone": "...",
      "adventure_slug": "rajasthan-royal-desert-dune",
      "batch_id": "a02de3a1-c843-4da3-8211-e614e19e808d",
      "batch_date": "15th Dec 2026",
      "group_size": 2,
      "vehicle_type": "Own 4x4",
      "message": "Optional note"
    }
    ```
  - **201 Success**: Displays a confirmation card showing the CRM booking reference (`leadId`), selected expedition, batch date, group size, and vehicle preference, plus next-step messaging ("Our expedition coordinator will contact you via WhatsApp/Phone to confirm your slot").
  - **Failure (`4xx`/`5xx`/network)**: Preserves form values, displays the API error message (such as sold-out conflict) or a retry prompt, and shows direct Phone/WhatsApp escalation links (`+91 93532 10349`). Never falls back to Web3Forms email.

### 3.2 Backend Public API Extension (`plus530adventure-dashboard/functions/api/routes/public.ts`)
- Extend `publicLeadSchema` to validate:
  - `batch_id` / `batchId`: optional UUID string (`z.string().uuid().optional()`).
  - `preferred_date` / `preferredDate`: optional string (`.trim().max(50).optional()`), accepted alongside `batch_date` / `batchDate` for flexible/custom dates.
  - `vehicle_type` / `vehicleType`: optional enum `['Own 4x4', 'Rented 4x4', 'Motorcycle', 'Passenger']`.
- In `handleCreateLead`:
  1. Resolve `adventureId` from `adventureSlug` (existing lookup).
  2. Resolve `batchId` and `preferredDate`:
     - If `batchId` is provided: query `adventureBatches` by `id`. If not found (or if `adventureId` was resolved and `batch.adventureId !== adventureId`), return `400 Bad Request`. If `batch.status` is `'sold_out'`, `'cancelled'`, or `'completed'`, return `409 Conflict` (`{ error: 'Selected departure batch is no longer available' }`). Backfill `preferredDate` from `batch.displayLabel` when omitted.
     - Else if `adventureId` and `preferredDate` are provided: attempt lookup in `adventureBatches` where `adventureId` matches and `displayLabel === preferredDate` or `startDate === preferredDate`; if a matching row is found, reject `sold_out`/`cancelled`/`completed` with `409` or link `batchId = batch.id`.
  3. Insert into `leads` with `status: 'new'`, `source: 'website'`, `priority: 'medium'`, `adventureId`, `adventureSlug`, `batchId`, `preferredDate`, `groupSize`, `vehicleType`, `message`.
  4. If `data.message` is non-empty, insert an initial `lead_activities` record (`type: 'note'`, `content: data.message`, `createdBy: 'Website Booking'`), matching the activity-note behavior in `routes/leads.ts`.
  5. Return `201` `{ success: true, leadId: newLead.id }`.

---

## 4. Testing Strategy & Verification

### 4.1 Fixing Existing Test Failures
- **`plus530adventure-dashboard/src/pages/Overview.test.tsx`**:
  - Replace hardcoded `nextFollowUpAt: '2026-12-01T10:00:00Z'` on `lead-3` with a dynamic relative future timestamp (`new Date(Date.now() + 7 * 86_400_000).toISOString()`) so KPI "Follow-ups Due" tests remain valid regardless of calendar date.
- **Date-fixture audit**:
  - Inspect remaining tests across both repos (`Settings.test.tsx`, `BatchesManager.test.tsx`, `dates.ts` helpers) to ensure no other future-date assertions depend on wall-clock time passing.

### 4.2 New TDD Coverage
- **Dashboard API (`functions/api/routes/public.test.ts`)**:
  - Persists `vehicle_type`, `group_size`, and explicit `batch_id` onto `leads`.
  - Auto-resolves `batch_id` when matching `adventure_slug` + `batch_date` are provided.
  - Returns `409` when booking into a `sold_out`, `cancelled`, or `completed` batch.
  - Inserts a `lead_activities` note when `message` is provided.
- **Website (`src/utils/booking.test.ts` + `scripts/verify-agentic.js`)**:
  - Tests `src/utils/booking.ts` pure helpers and submission client: URL param parsing, live `/api/adventures/public` batch merging, filtering out `completed`/`cancelled` batches, `sold_out` handling, default vehicle inference (`Motorcycle` vs `Own 4x4`), CRM-only `POST /api/leads/public` payload, error preservation, and confirming `api.web3forms.com` is never invoked.
  - `verify-agentic.js`: assert `dist/book/index.html` exists and renders valid `<h1>` and booking form markers, and verify tour pages route **"Book Now"** links to `/book?...` instead of `/contact?...`.

### 4.3 Localhost, Stage & Production Verification
1. Open GitHub issue in `the-yadu/plus530adventure` per `AGENTS.md` before coding.
2. Run all unit tests + builds in both repos (`vitest run`, `tsc && vite build`, `astro build`, `verify-agentic.js`).
3. Migrate & seed Neon `stage` branch (`0001_secret_bloodaxe.sql` + super admin seed).
4. Configure and start localhost Dashboard/API (`:8788`) + localhost Astro site (`:4321`) connected to Neon **`stage`**, verify a real booking submission from `/book` lands in Stage CRM with `batchId`, `groupSize`, `vehicleType`.
5. Deploy updated `plus530adventure-dashboard-stage` and new `plus530adventure-stage`, verify live stage HTTP & booking flow, then roll out to Production and push `plus530adventure` to `origin/main`.
