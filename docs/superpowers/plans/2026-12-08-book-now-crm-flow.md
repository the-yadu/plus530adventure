# Book Now CRM Flow, Test Fixes & Stage Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the legacy email-style `"Book Now"` redirect flow with a dedicated CRM-only `/book` booking experience, extend `POST /api/leads/public` for `batch_id` and `vehicle_type`, fix the date-sensitive `Overview.test.tsx` failure, and align localhost + Cloudflare Stage/Prod environments against the Neon `stage` and `production` branches.

**Architecture:** `plus530adventure` adds a dedicated `/book` Astro page backed by testable client/hydration utilities (`src/utils/booking.ts`) that load live `adventure_batches` availability from `GET /api/adventures/public` and submit bookings exclusively to `POST /api/leads/public` (no Web3Forms fallback). `plus530adventure-dashboard` extends `public.ts` to validate `vehicle_type` and `batch_id`, automatically resolve matching `adventure_batches`, and return `409 Conflict` for unavailable batches, while localhost runs against the Neon `stage` branch before syncing Stage and Production Cloudflare Pages projects.

**Architecture Diagram:**

```mermaid
graph TD
    subgraph "Public Website (plus530adventure)"
        Tours["car-tours / motorcycle-tours / timeline"] -->|"/book?adventure=...&batch=..."| BookPage["src/pages/book.astro"]
        BookPage --> BookingUtils["src/utils/booking.ts"]
        Contact["src/pages/contact.astro (General Inquiries)"]
    end

    subgraph "Dashboard & API (plus530adventure-dashboard)"
        BookingUtils -->|"GET /api/adventures/public"| PublicAPI["functions/api/routes/public.ts"]
        BookingUtils -->|"POST /api/leads/public (CRM only)"| PublicAPI
        PublicAPI --> DB[("Neon Postgres: stage / production")]
        CRM["Leads CRM Kanban & Drawer"] --> DB
    end
```

**Tech Stack:** Astro 4, TypeScript, Tailwind CSS, Vitest, Hono, Cloudflare Pages Functions, Drizzle ORM, Neon PostgreSQL, Zod, Wrangler 3.

## Global Constraints

- Keep the API inside `plus530adventure-dashboard/functions/api/*` (no separate Worker repo).
- `/book` must NEVER call `api.web3forms.com/submit` — bookings go strictly to `/api/leads/public`.
- Keep `plus530adventure/src/pages/contact.astro` intact enough that `scripts/verify-agentic.js` compliance assertions continue to pass.
- Localhost runs against the Neon `stage` branch (`br-nameless-credit-a1m0tpvy` / `ep-rapid-hat-a1s1pv9p-pooler`), never `production`.
- Follow `plus530adventure/AGENTS.md`: open and track a GitHub issue in `the-yadu/plus530adventure` before writing website code.
- Follow TDD: write failing tests before implementation for every behavior task.

---

### Task 1: Fix Date-Sensitive Test & Secure `.dev.vars` Ignore Rule (`plus530adventure-dashboard`)

**Files:**
- Modify: `plus530adventure-dashboard/src/pages/Overview.test.tsx:40-50`
- Modify: `plus530adventure-dashboard/.gitignore:28-33`

**Interfaces:**
- Produces: Deterministic `Overview.test.tsx` `lead-3` future timestamp; `.dev.vars` ignored by Git.

- [ ] **Step 1: Verify the current failure in `Overview.test.tsx`**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure-dashboard && pnpm vitest run src/pages/Overview.test.tsx`
Expected: FAIL at `src/pages/Overview.test.tsx:188` (`Unable to find an element with the text: 2`) because `lead-3.nextFollowUpAt` (`'2026-12-01T10:00:00Z'`) is now in the past.

- [ ] **Step 2: Update `Overview.test.tsx` to use a relative future follow-up date and add `.dev.vars` to `.gitignore`**

In `plus530adventure-dashboard/src/pages/Overview.test.tsx`:
```diff
   {
     id: 'lead-3',
     name: 'Vikram Singh',
     phone: '+91 99887 76655',
     email: 'vikram@example.com',
     adventureSlug: 'zanskar-traverse',
     status: 'contacted',
     priority: 'low',
-    nextFollowUpAt: '2026-12-01T10:00:00Z', // Far future
+    nextFollowUpAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), // Always in future
     message: 'Planning for next season',
     createdAt: '2026-10-09T12:00:00Z',
   },
```

In `plus530adventure-dashboard/.gitignore`:
```diff
 # Environment and local files
 .env
 .env.local
 .env.*.local
 *.local
+.dev.vars
```

- [ ] **Step 3: Run full dashboard Vitest suite to verify all 39 files pass**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure-dashboard && pnpm test`
Expected: PASS — `Test Files  39 passed (39)`, `Tests  376 passed (376)`.

- [ ] **Step 4: Commit the test & gitignore fix**

```bash
cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure-dashboard
git add src/pages/Overview.test.tsx .gitignore
git commit -m "fix(test): use relative future date in Overview test and ignore .dev.vars"
```

---

### Task 2: Extend `POST /api/leads/public` with `batch_id`, `vehicle_type` & Batch Availability Guard (`plus530adventure-dashboard`)

**Files:**
- Modify: `plus530adventure-dashboard/functions/api/routes/public.ts:1-136`
- Modify: `plus530adventure-dashboard/functions/api/routes/public.test.ts:1-304`

**Interfaces:**
- Consumes: `adventureBatches`, `adventures`, `leads` from `drizzle/schema.ts`.
- Produces: Updated `publicLeadSchema` accepting `batch_id`/`batchId`, `preferred_date`/`preferredDate`, `vehicle_type`/`vehicleType`; `POST /api/leads/public` resolving `batchId` and returning `409` on `sold_out`/`cancelled`/`completed` batches or `400` on invalid/mismatched `batch_id`.

- [ ] **Step 1: Write failing tests in `functions/api/routes/public.test.ts`**

Add schema validation tests inside `describe('Public Route Validation - publicLeadSchema', ...)`:
```ts
  it('should validate batch_id (UUID), preferred_date, and vehicle_type', () => {
    const validBooking = {
      name: 'Rohan Mehta',
      email: 'rohan@example.com',
      phone: '+91 98111 22334',
      adventure_slug: 'bhutan-overland',
      batch_id: '11111111-1111-4111-8111-111111111111',
      batch_date: '15th Oct 2026',
      group_size: 3,
      vehicle_type: 'Own 4x4',
    };
    const parsed = publicLeadSchema.safeParse(validBooking);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.batch_id).toBe('11111111-1111-4111-8111-111111111111');
      expect(parsed.data.vehicle_type).toBe('Own 4x4');
    }
  });

  it('should reject invalid batch_id UUID or unknown vehicle_type', () => {
    expect(
      publicLeadSchema.safeParse({
        name: 'Test',
        email: 'test@example.com',
        phone: '9876543210',
        batch_id: 'not-a-uuid',
      }).success
    ).toBe(false);

    expect(
      publicLeadSchema.safeParse({
        name: 'Test',
        email: 'test@example.com',
        phone: '9876543210',
        vehicle_type: 'Helicopter',
      }).success
    ).toBe(false);
  });
```

Update `mockDb.query` in `beforeEach` of `describe('Public API Routes - /leads/public and /adventures/public', ...)` to add:
```ts
        adventureBatches: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
```
And add route behavior tests inside `describe('POST /leads/public', ...)`:
```ts
    it('should persist batch_id, group_size, and vehicle_type when explicit batch_id is valid and open', async () => {
      const insertValuesMock = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'lead-booking-1' }]),
      });
      mockDb.insert.mockReturnValue({ values: insertValuesMock });
      mockDb.query.adventureBatches.findFirst.mockResolvedValue({
        id: '22222222-2222-4222-8222-222222222222',
        adventureId: 'adv-uuid-1',
        displayLabel: '15th Dec 2026',
        startDate: '2026-12-15',
        status: 'open',
      });

      const res = await app.request('/leads/public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Meera Nair',
          email: 'meera@example.com',
          phone: '+91 9876501234',
          adventure_slug: 'spiti-valley-overland',
          batch_id: '22222222-2222-4222-8222-222222222222',
          group_size: 2,
          vehicle_type: 'Rented 4x4',
        }),
      });

      expect(res.status).toBe(201);
      expect(insertValuesMock).toHaveBeenCalledWith(
        expect.objectContaining({
          adventureId: 'adv-uuid-1',
          batchId: '22222222-2222-4222-8222-222222222222',
          preferredDate: '15th Dec 2026',
          groupSize: 2,
          vehicleType: 'Rented 4x4',
          source: 'website',
          status: 'new',
        })
      );
    });

    it('should auto-resolve batchId from adventureId and batch_date when batch_id is omitted', async () => {
      const insertValuesMock = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'lead-booking-2' }]),
      });
      mockDb.insert.mockReturnValue({ values: insertValuesMock });
      mockDb.query.adventureBatches.findFirst.mockResolvedValue({
        id: '33333333-3333-4333-8333-333333333333',
        adventureId: 'adv-uuid-1',
        displayLabel: '15th Oct 2026',
        startDate: '2026-10-15',
        status: 'filling_fast',
      });

      const res = await app.request('/leads/public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Kabir Verma',
          email: 'kabir@example.com',
          phone: '9988776655',
          adventure_slug: 'spiti-valley-overland',
          batch_date: '15th Oct 2026',
          vehicle_type: 'Own 4x4',
        }),
      });

      expect(res.status).toBe(201);
      expect(insertValuesMock).toHaveBeenCalledWith(
        expect.objectContaining({
          batchId: '33333333-3333-4333-8333-333333333333',
          preferredDate: '15th Oct 2026',
          vehicleType: 'Own 4x4',
        })
      );
    });

    it('should return 409 when selected batch is sold_out, cancelled, or completed', async () => {
      mockDb.query.adventureBatches.findFirst.mockResolvedValue({
        id: '44444444-4444-4444-8444-444444444444',
        adventureId: 'adv-uuid-1',
        displayLabel: '20th Dec 2026',
        startDate: '2026-12-20',
        status: 'sold_out',
      });

      const res = await app.request('/leads/public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tara Rao',
          email: 'tara@example.com',
          phone: '9876543210',
          adventure_slug: 'spiti-valley-overland',
          batch_id: '44444444-4444-4444-8444-444444444444',
        }),
      });

      expect(res.status).toBe(409);
      const data = await res.json();
      expect(data.error).toMatch(/no longer available/i);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it('should return 400 when explicit batch_id does not exist or belongs to another adventure', async () => {
      mockDb.query.adventureBatches.findFirst.mockResolvedValue({
        id: '55555555-5555-4555-8555-555555555555',
        adventureId: 'different-adventure-id',
        displayLabel: '25th Dec 2026',
        startDate: '2026-12-25',
        status: 'open',
      });

      const res = await app.request('/leads/public', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Tara Rao',
          email: 'tara@example.com',
          phone: '9876543210',
          adventure_slug: 'spiti-valley-overland',
          batch_id: '55555555-5555-4555-8555-555555555555',
        }),
      });

      expect(res.status).toBe(400);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });
```

- [ ] **Step 2: Run `public.test.ts` to confirm the new tests fail**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure-dashboard && pnpm vitest run functions/api/routes/public.test.ts`
Expected: FAIL on the new tests (missing `batch_id`/`vehicle_type` schema support, `409` handling, and `batchId`/`vehicleType` persistence).

- [ ] **Step 3: Implement the schema and handler updates in `functions/api/routes/public.ts`**

Update imports and `publicLeadSchema` + `handleCreateLead` in `plus530adventure-dashboard/functions/api/routes/public.ts`:
```ts
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { and, eq, or } from 'drizzle-orm';
import { createDb, type DbClient } from '../../../drizzle/db';
import {
  adventureBatches,
  adventures,
  leads,
  type LeadVehicleType,
} from '../../../drizzle/schema';

const VEHICLE_TYPES = ['Own 4x4', 'Rented 4x4', 'Motorcycle', 'Passenger'] as const;
const UNAVAILABLE_BATCH_STATUSES = new Set(['sold_out', 'cancelled', 'completed']);

export const publicLeadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(100, 'Name must be 100 characters or fewer'),
  email: z
    .string()
    .trim()
    .email('Invalid email address')
    .max(100, 'Email must be 100 characters or fewer')
    .toLowerCase(),
  phone: z
    .string()
    .trim()
    .min(1, 'Phone is required')
    .max(30, 'Phone must be 30 characters or fewer'),
  adventure_slug: z.string().trim().max(100).optional(),
  adventureSlug: z.string().trim().max(100).optional(),
  batch_id: z.string().uuid('Invalid batch ID').optional(),
  batchId: z.string().uuid('Invalid batch ID').optional(),
  batch_date: z.string().trim().max(50).optional(),
  batchDate: z.string().trim().max(50).optional(),
  preferred_date: z.string().trim().max(50).optional(),
  preferredDate: z.string().trim().max(50).optional(),
  message: z.string().trim().max(2000, 'Message must be 2000 characters or fewer').optional(),
  group_size: z.number().int().positive().max(50).optional(),
  groupSize: z.number().int().positive().max(50).optional(),
  vehicle_type: z.enum(VEHICLE_TYPES).optional(),
  vehicleType: z.enum(VEHICLE_TYPES).optional(),
});
```

Inside `handleCreateLead`:
```ts
  const data = validationResult.data;
  const adventureSlug = data.adventure_slug || data.adventureSlug || null;
  const explicitBatchId = data.batch_id || data.batchId || null;
  let preferredDate =
    data.batch_date ||
    data.batchDate ||
    data.preferred_date ||
    data.preferredDate ||
    null;
  const groupSize = data.group_size || data.groupSize || 1;
  const vehicleType = (data.vehicle_type || data.vehicleType || null) as LeadVehicleType | null;
```
And inside `try` after resolving `adventureId`:
```ts
    let batchId: string | null = null;
    const batchesQuery = db.query?.adventureBatches;

    if (explicitBatchId && batchesQuery?.findFirst) {
      const batch = await batchesQuery.findFirst({
        where: eq(adventureBatches.id, explicitBatchId),
      });
      if (!batch || (adventureId && batch.adventureId !== adventureId)) {
        return c.json({ error: 'Selected departure batch does not match expedition' }, 400);
      }
      if (UNAVAILABLE_BATCH_STATUSES.has(batch.status)) {
        return c.json({ error: 'Selected departure batch is no longer available' }, 409);
      }
      batchId = batch.id;
      if (!preferredDate) {
        preferredDate = batch.displayLabel;
      }
    } else if (adventureId && preferredDate && batchesQuery?.findFirst) {
      try {
        const matchedBatch = await batchesQuery.findFirst({
          where: and(
            eq(adventureBatches.adventureId, adventureId),
            or(
              eq(adventureBatches.displayLabel, preferredDate),
              eq(adventureBatches.startDate, preferredDate)
            )
          ),
        });
        if (matchedBatch) {
          if (UNAVAILABLE_BATCH_STATUSES.has(matchedBatch.status)) {
            return c.json({ error: 'Selected departure batch is no longer available' }, 409);
          }
          batchId = matchedBatch.id;
        }
      } catch {
        // Fallback: preserve preferredDate text even if batch lookup fails
      }
    }

    const [newLead] = await db
      .insert(leads)
      .values({
        name: data.name,
        email: data.email,
        phone: data.phone,
        adventureSlug: adventureSlug,
        adventureId: adventureId,
        batchId: batchId,
        preferredDate: preferredDate,
        message: data.message || null,
        status: 'new',
        source: 'website',
        priority: 'medium',
        groupSize: groupSize,
        vehicleType: vehicleType,
      })
      .returning({ id: leads.id });

    return c.json({ success: true, leadId: newLead.id }, 201);
```

- [ ] **Step 4: Run tests and TypeScript build to verify pass**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure-dashboard && pnpm vitest run functions/api/routes/public.test.ts && pnpm test && pnpm build`
Expected: PASS — all tests pass (`39/39` test files) and `tsc && vite build` compiles cleanly.

- [ ] **Step 5: Commit API changes**

```bash
cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure-dashboard
git add functions/api/routes/public.ts functions/api/routes/public.test.ts
git commit -m "feat(api): support batch_id and vehicle_type with availability guard on public lead bookings"
```

---

### Task 3: Booking Utilities & CRM-Only Submission Client (`plus530adventure`)

**Files:**
- Create: `plus530adventure/src/utils/booking.ts`
- Create: `plus530adventure/src/utils/booking.test.ts`

**Interfaces:**
- Consumes: `ApiAdventure`, `ApiBatch`, `getDashboardApiUrl`, `transformApiAdventure` from `src/utils/adventures-data.ts`; `parseBatchDate`, `getUpcomingBatchDates` from `src/utils/dates.ts`; `Adventure`, `adventures` from `src/data/adventures.ts`.
- Produces: `BookingAdventureOption`, `BookingBatchOption`, `VehiclePreference`, `BookingSubmissionPayload`, `BookingSubmissionResult`, `VEHICLE_OPTIONS`, `getDefaultVehicleForType`, `normalizeBookingAdventures`, `fetchLiveBookingAdventures`, `resolveInitialSelection`, `formatBatchOptionLabel`, `submitBookingToCrm`.

- [ ] **Step 1: Open a GitHub issue in `the-yadu/plus530adventure` (per `AGENTS.md`)**

Run:
```bash
cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure
gh issue create --title "Switch Book Now flow from legacy email contact form to dedicated CRM booking page" --body "Replace /contact?adventure=... redirect on Book Now / Book This Adventure / Book This Batch buttons with dedicated /book CRM booking flow capturing batch, group size, and vehicle preference with zero Web3Forms email usage." --label "enhancement"
```
Record the created issue number (`#<issue>`) for commits.

- [ ] **Step 2: Write failing TDD tests in `plus530adventure/src/utils/booking.test.ts`**

Create `plus530adventure/src/utils/booking.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getDefaultVehicleForType,
  normalizeBookingAdventures,
  fetchLiveBookingAdventures,
  resolveInitialSelection,
  formatBatchOptionLabel,
  submitBookingToCrm,
  type BookingAdventureOption,
} from './booking';

describe('booking utilities', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('infers default vehicle preference from adventure type', () => {
    expect(getDefaultVehicleForType('motorcycle')).toBe('Motorcycle');
    expect(getDefaultVehicleForType('car')).toBe('Own 4x4');
    expect(getDefaultVehicleForType('hiking')).toBe('Passenger');
  });

  it('normalizes live API adventures, keeps open/filling_fast/sold_out upcoming batches, and excludes cancelled/completed/past batches', () => {
    const refDate = new Date('2026-12-08T00:00:00Z');
    const apiPayload = [
      {
        id: 'adv-1',
        slug: 'rajasthan-royal-desert-dune',
        type: 'car',
        title: 'Rajasthan Royal Desert',
        price: '₹85,000',
        batches: [
          {
            id: 'b-open',
            displayLabel: '15th Dec 2026',
            startDate: '2026-12-15',
            status: 'open',
            seatsTotal: 10,
            seatsBooked: 4,
          },
          {
            id: 'b-sold',
            displayLabel: '20th Dec 2026',
            startDate: '2026-12-20',
            status: 'sold_out',
            seatsTotal: 10,
            seatsBooked: 10,
          },
          {
            id: 'b-past',
            displayLabel: '01st Nov 2026',
            startDate: '2026-11-01',
            status: 'open',
            seatsTotal: 10,
            seatsBooked: 1,
          },
          {
            id: 'b-cancelled',
            displayLabel: '25th Dec 2026',
            startDate: '2026-12-25',
            status: 'cancelled',
            seatsTotal: 10,
            seatsBooked: 0,
          },
        ],
      },
    ];

    const normalized = normalizeBookingAdventures(apiPayload, refDate);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].batches.map((b) => b.id)).toEqual(['b-open', 'b-sold']);
    expect(normalized[0].batches[0].seatsRemaining).toBe(6);
    expect(normalized[0].batches[1].seatsRemaining).toBe(0);
  });

  it('formats batch option labels with remaining seats and sold-out state', () => {
    expect(
      formatBatchOptionLabel({
        id: 'b1',
        displayLabel: '15th Dec 2026',
        startDate: '2026-12-15',
        status: 'open',
        seatsTotal: 10,
        seatsBooked: 4,
        seatsRemaining: 6,
      })
    ).toBe('15th Dec 2026 — 6 seats left');

    expect(
      formatBatchOptionLabel({
        id: 'b2',
        displayLabel: '20th Dec 2026',
        startDate: '2026-12-20',
        status: 'filling_fast',
        seatsTotal: 10,
        seatsBooked: 8,
        seatsRemaining: 2,
      })
    ).toBe('20th Dec 2026 — Filling Fast (2 seats left)');

    expect(
      formatBatchOptionLabel({
        id: 'b3',
        displayLabel: '25th Dec 2026',
        startDate: '2026-12-25',
        status: 'sold_out',
        seatsTotal: 10,
        seatsBooked: 10,
        seatsRemaining: 0,
      })
    ).toBe('25th Dec 2026 — Sold Out');
  });

  it('resolves initial adventure and batch from URL query parameters by id, displayLabel, or startDate', () => {
    const options: BookingAdventureOption[] = [
      {
        slug: 'rajasthan-royal-desert-dune',
        title: 'Rajasthan Royal Desert',
        type: 'car',
        price: '₹85,000',
        batches: [
          {
            id: 'b-1',
            displayLabel: '15th Dec 2026',
            startDate: '2026-12-15',
            status: 'open',
            seatsTotal: 10,
            seatsBooked: 3,
            seatsRemaining: 7,
          },
        ],
      },
    ];

    expect(resolveInitialSelection(options, '?adventure=rajasthan-royal-desert-dune&batch=15th%20Dec%202026')).toEqual({
      adventureSlug: 'rajasthan-royal-desert-dune',
      batchId: 'b-1',
      batchDate: '15th Dec 2026',
    });

    expect(resolveInitialSelection(options, '?adventure=rajasthan-royal-desert-dune&batch=b-1')).toEqual({
      adventureSlug: 'rajasthan-royal-desert-dune',
      batchId: 'b-1',
      batchDate: '15th Dec 2026',
    });
  });

  it('fetches live adventures from /api/adventures/public and falls back on failure', async () => {
    const fallback: BookingAdventureOption[] = [
      {
        slug: 'fallback-trip',
        title: 'Fallback Trip',
        type: 'car',
        price: '₹10,000',
        batches: [],
      },
    ];

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          adventures: [
            {
              slug: 'northeast-expedition-2027',
              title: 'Northeast Expedition',
              type: 'car',
              price: '₹2,85,000',
              batches: [
                {
                  id: 'b-ne-1',
                  displayLabel: '15th Jan 2027',
                  startDate: '2027-01-15',
                  status: 'open',
                  seatsTotal: 10,
                  seatsBooked: 1,
                },
              ],
            },
          ],
        }),
        { status: 200 }
      )
    );

    const live = await fetchLiveBookingAdventures(
      'https://dashboard.plus530adventure.com/',
      fallback,
      fetchMock,
      new Date('2026-12-08T00:00:00Z')
    );

    expect(fetchMock).toHaveBeenCalledWith(
      'https://dashboard.plus530adventure.com/api/adventures/public',
      expect.any(Object)
    );
    expect(live[0].slug).toBe('northeast-expedition-2027');
    expect(live[0].batches[0].seatsRemaining).toBe(9);

    const failingFetch = vi.fn().mockRejectedValue(new Error('Network down'));
    const recovered = await fetchLiveBookingAdventures(
      'https://dashboard.plus530adventure.com',
      fallback,
      failingFetch
    );
    expect(recovered).toEqual(fallback);
  });

  it('submits booking exclusively to /api/leads/public without calling Web3Forms', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, leadId: 'lead-123' }), { status: 201 })
    );

    const result = await submitBookingToCrm(
      'https://dashboard.plus530adventure.com/',
      {
        name: 'Aarav Sharma',
        email: 'aarav@example.com',
        phone: '+91 9876543210',
        adventure_slug: 'rajasthan-royal-desert-dune',
        batch_id: '11111111-1111-4111-8111-111111111111',
        batch_date: '15th Dec 2026',
        group_size: 2,
        vehicle_type: 'Own 4x4',
        message: 'Joining with family',
      },
      fetchMock
    );

    expect(result).toEqual({ ok: true, leadId: 'lead-123' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://dashboard.plus530adventure.com/api/leads/public');
    expect(url).not.toContain('web3forms');
    expect(JSON.parse(init.body)).toEqual({
      name: 'Aarav Sharma',
      email: 'aarav@example.com',
      phone: '+91 9876543210',
      adventure_slug: 'rajasthan-royal-desert-dune',
      batch_id: '11111111-1111-4111-8111-111111111111',
      batch_date: '15th Dec 2026',
      group_size: 2,
      vehicle_type: 'Own 4x4',
      message: 'Joining with family',
    });
  });

  it('returns clear error message on 409 conflict or network failure', async () => {
    const conflictFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Selected departure batch is no longer available' }), {
        status: 409,
      })
    );

    const conflictResult = await submitBookingToCrm(
      'https://dashboard.plus530adventure.com',
      {
        name: 'Aarav',
        email: 'aarav@example.com',
        phone: '9876543210',
        group_size: 1,
      },
      conflictFetch
    );
    expect(conflictResult).toEqual({
      ok: false,
      status: 409,
      error: 'Selected departure batch is no longer available',
    });
  });
});
```

- [ ] **Step 3: Run `booking.test.ts` to verify failure**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure && pnpm vitest run src/utils/booking.test.ts`
Expected: FAIL — `Cannot find module './booking'`.

- [ ] **Step 4: Implement `plus530adventure/src/utils/booking.ts`**

Create `plus530adventure/src/utils/booking.ts`:
```ts
import type { Adventure, AdventureType } from '../data/adventures';
import type { ApiAdventure, ApiBatch } from './adventures-data';
import { getUpcomingBatchDates, parseBatchDate } from './dates';

export type VehiclePreference = 'Own 4x4' | 'Rented 4x4' | 'Motorcycle' | 'Passenger';

export const VEHICLE_OPTIONS: readonly VehiclePreference[] = [
  'Own 4x4',
  'Rented 4x4',
  'Motorcycle',
  'Passenger',
] as const;

export interface BookingBatchOption {
  id: string;
  displayLabel: string;
  startDate: string;
  status: string;
  seatsTotal: number;
  seatsBooked: number;
  seatsRemaining: number;
}

export interface BookingAdventureOption {
  slug: string;
  title: string;
  type: AdventureType;
  price: string;
  batches: BookingBatchOption[];
}

export interface BookingSubmissionPayload {
  name: string;
  email: string;
  phone: string;
  adventure_slug?: string;
  batch_id?: string;
  batch_date?: string;
  group_size: number;
  vehicle_type?: VehiclePreference;
  message?: string;
}

export type BookingSubmissionResult =
  | { ok: true; leadId: string }
  | { ok: false; status?: number; error: string };

const INACTIVE_BATCH_STATUSES = new Set(['cancelled', 'completed']);

export function getDefaultVehicleForType(type?: AdventureType | string): VehiclePreference {
  if (type === 'motorcycle') return 'Motorcycle';
  if (type === 'hiking') return 'Passenger';
  return 'Own 4x4';
}

function isBatchUpcoming(dateText: string, referenceDate: Date): boolean {
  const parsed = parseBatchDate(dateText);
  if (!parsed) return true;
  const endOfDay = new Date(parsed);
  endOfDay.setHours(23, 59, 59, 999);
  return endOfDay.getTime() >= referenceDate.getTime();
}

function toBookingBatch(batch: ApiBatch): BookingBatchOption | null {
  if (!batch || typeof batch !== 'object') return null;
  const status = String(batch.status || 'open');
  if (INACTIVE_BATCH_STATUSES.has(status)) return null;

  const displayLabel = String(batch.displayLabel || batch.startDate || '').trim();
  const startDate = String(batch.startDate || displayLabel).trim();
  if (!displayLabel) return null;

  const seatsTotal = typeof batch.seatsTotal === 'number' ? batch.seatsTotal : 10;
  const seatsBooked = typeof batch.seatsBooked === 'number' ? batch.seatsBooked : 0;

  return {
    id: String(batch.id || ''),
    displayLabel,
    startDate,
    status,
    seatsTotal,
    seatsBooked,
    seatsRemaining: Math.max(0, seatsTotal - seatsBooked),
  };
}

export function normalizeBookingAdventures(
  rawList: Array<ApiAdventure | Adventure>,
  referenceDate: Date = new Date()
): BookingAdventureOption[] {
  if (!Array.isArray(rawList)) return [];

  return rawList
    .filter((item): item is ApiAdventure | Adventure => Boolean(item && typeof item === 'object' && item.slug))
    .map((item) => {
      const apiBatches = (item as ApiAdventure).batches;
      let batches: BookingBatchOption[] = [];

      if (Array.isArray(apiBatches) && apiBatches.length > 0) {
        batches = apiBatches
          .map(toBookingBatch)
          .filter((b): b is BookingBatchOption => b !== null)
          .filter((b) => isBatchUpcoming(b.startDate || b.displayLabel, referenceDate));
      } else if (Array.isArray(item.nextBatchDates)) {
        batches = getUpcomingBatchDates(item.nextBatchDates, referenceDate).map((label) => ({
          id: '',
          displayLabel: label,
          startDate: label,
          status: 'open',
          seatsTotal: 10,
          seatsBooked: 0,
          seatsRemaining: 10,
        }));
      }

      const rawType = String(item.type || 'car');
      const advType: AdventureType =
        rawType === 'motorcycle' || rawType === 'hiking' ? rawType : 'car';

      return {
        slug: String(item.slug),
        title: String(item.title || item.slug),
        type: advType,
        price: String(item.price || ''),
        batches,
      };
    });
}

export function formatBatchOptionLabel(batch: BookingBatchOption): string {
  if (batch.status === 'sold_out' || batch.seatsRemaining <= 0) {
    return `${batch.displayLabel} — Sold Out`;
  }
  if (batch.status === 'filling_fast') {
    return `${batch.displayLabel} — Filling Fast (${batch.seatsRemaining} ${batch.seatsRemaining === 1 ? 'seat' : 'seats'} left)`;
  }
  return `${batch.displayLabel} — ${batch.seatsRemaining} ${batch.seatsRemaining === 1 ? 'seat' : 'seats'} left`;
}

export function resolveInitialSelection(
  options: BookingAdventureOption[],
  search: string
): { adventureSlug: string; batchId: string; batchDate: string } {
  const params = new URLSearchParams(search);
  const rawSlug = params.get('adventure')?.trim() || '';
  const rawBatch = params.get('batch')?.trim() || '';

  const adventure = options.find((a) => a.slug === rawSlug);
  if (!adventure) {
    return { adventureSlug: '', batchId: '', batchDate: rawBatch };
  }

  const matchedBatch =
    (rawBatch
      ? adventure.batches.find(
          (b) =>
            b.id === rawBatch ||
            b.displayLabel === rawBatch ||
            b.startDate === rawBatch
        )
      : undefined) ||
    adventure.batches.find((b) => b.status !== 'sold_out');

  return {
    adventureSlug: adventure.slug,
    batchId: matchedBatch?.id || '',
    batchDate: matchedBatch?.displayLabel || rawBatch,
  };
}

export async function fetchLiveBookingAdventures(
  apiUrl: string | undefined,
  fallback: BookingAdventureOption[],
  fetchImpl: typeof fetch = fetch,
  referenceDate: Date = new Date()
): Promise<BookingAdventureOption[]> {
  if (!apiUrl || !apiUrl.trim()) {
    return fallback;
  }

  try {
    const cleanUrl = apiUrl.trim().replace(/\/+$/, '');
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(4000)
        : undefined;
    const response = await fetchImpl(`${cleanUrl}/api/adventures/public`, { signal });
    if (!response.ok) {
      return fallback;
    }
    const payload = (await response.json()) as { adventures?: ApiAdventure[] };
    if (!payload || !Array.isArray(payload.adventures) || payload.adventures.length === 0) {
      return fallback;
    }
    const normalized = normalizeBookingAdventures(payload.adventures, referenceDate);
    return normalized.length > 0 ? normalized : fallback;
  } catch {
    return fallback;
  }
}

export async function submitBookingToCrm(
  apiUrl: string | undefined,
  payload: BookingSubmissionPayload,
  fetchImpl: typeof fetch = fetch
): Promise<BookingSubmissionResult> {
  if (!apiUrl || !apiUrl.trim()) {
    return {
      ok: false,
      error: 'Booking service URL is not configured. Please reach out on WhatsApp or phone.',
    };
  }

  try {
    const cleanUrl = apiUrl.trim().replace(/\/+$/, '');
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(8000)
        : undefined;

    const response = await fetchImpl(`${cleanUrl}/api/leads/public`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      leadId?: string;
      error?: string;
    };

    if (response.ok && data.leadId) {
      return { ok: true, leadId: data.leadId };
    }

    return {
      ok: false,
      status: response.status,
      error: data.error || 'Could not save your booking request. Please try again.',
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach our booking system right now. Please try again or contact us on WhatsApp.',
    };
  }
}
```

- [ ] **Step 5: Run Vitest tests to verify pass**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure && pnpm test`
Expected: PASS — `2` test files (`adventures-data.test.ts` + `booking.test.ts`), all tests passing.

- [ ] **Step 6: Commit booking utilities**

```bash
cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure
git add src/utils/booking.ts src/utils/booking.test.ts
git commit -m "feat(booking): add CRM-only booking utilities and live batch availability hydration (#<issue>)"
```

---

### Task 4: Dedicated `/book` Page, "Book Now" Link Updates & Agentic Verification (`plus530adventure`)

**Files:**
- Create: `plus530adventure/src/pages/book.astro`
- Modify: `plus530adventure/src/pages/car-tours/[slug].astro:131-135,273-278`
- Modify: `plus530adventure/src/pages/motorcycle-tours/[slug].astro:132-136,274-279`
- Modify: `plus530adventure/src/pages/timeline.astro:149-155`
- Modify: `plus530adventure/scripts/verify-agentic.js:95-101`
- Update: `plus530adventure/.env` (`PUBLIC_DASHBOARD_API_URL=https://dashboard.plus530adventure.com`)

**Interfaces:**
- Consumes: `booking.ts` (`fetchLiveBookingAdventures`, `formatBatchOptionLabel`, `getDefaultVehicleForType`, `normalizeBookingAdventures`, `resolveInitialSelection`, `submitBookingToCrm`, `VEHICLE_OPTIONS`).
- Produces: `/book` route built into `dist/book/index.html`, all `"Book Now"` / `"Book This Adventure"` / `"Book This Batch"` links pointing to `/book?...`.

- [ ] **Step 1: Add `/book` & CTA link assertions in `scripts/verify-agentic.js` (TDD gate for build verification)**

Append to `plus530adventure/scripts/verify-agentic.js` before the final `console.log('\nAll Agentic Verification Checks Passed Successfully!');`:
```js
// 6. Verify dedicated /book CRM booking route and tour Book Now links
const bookPath = path.resolve('dist/book/index.html');
if (!fs.existsSync(bookPath)) {
  console.error('FAIL: Dedicated booking page dist/book/index.html does not exist.');
  process.exit(1);
}
const bookHtml = fs.readFileSync(bookPath, 'utf8');
if (!bookHtml.includes('id="booking-form"') || bookHtml.includes('api.web3forms.com')) {
  console.error('FAIL: dist/book/index.html must contain booking-form and must not embed Web3Forms.');
  process.exit(1);
}
console.log('PASS: dist/book/index.html verified (CRM booking form present, no Web3Forms).');

const timelineHtml = fs.readFileSync(path.resolve('dist/timeline/index.html'), 'utf8');
if (timelineHtml.includes('/contact?adventure=')) {
  console.error('FAIL: dist/timeline/index.html still routes booking links to /contact.');
  process.exit(1);
}
const sampleTourHtml = fs.readFileSync(path.resolve('dist/car-tours/bhutan-overland/index.html'), 'utf8');
if (!sampleTourHtml.includes('/book?adventure=bhutan-overland') || sampleTourHtml.includes('/contact?adventure=')) {
  console.error('FAIL: Tour page Book Now links must point to /book?adventure=...');
  process.exit(1);
}
console.log('PASS: Tour and timeline booking CTAs route to /book.');
```

- [ ] **Step 2: Run `pnpm build && pnpm verify` to confirm the new verification checks fail before `/book` exists**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure && pnpm build && pnpm verify`
Expected: FAIL — `dist/book/index.html does not exist.`

- [ ] **Step 3: Create `plus530adventure/src/pages/book.astro`**

Create `plus530adventure/src/pages/book.astro`:
```astro
---
import Layout from '../layouts/Layout.astro';
import Container from '../components/ui/Container.astro';
import { Calendar, CheckCircle2, Phone, ShieldCheck, Users, Car } from '@lucide/astro';
import { getPublishedAdventures } from '../utils/adventures-data';
import { normalizeBookingAdventures, VEHICLE_OPTIONS } from '../utils/booking';
import { SITE_PHONE, SITE_PHONE_RAW, WHATSAPP_COMMUNITY_URL } from '../data/config';

const adventures = await getPublishedAdventures();
const initialBookingAdventures = normalizeBookingAdventures(adventures);
---

<Layout
  title="Book Your Expedition | Plus530 Adventure"
  description="Reserve your spot on an upcoming Plus530 Adventure self-drive 4x4 convoy or motorcycle expedition."
>
  <div>
    <section class="bg-gray-900 text-white py-14">
      <Container className="text-center">
        <span class="inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-orange-600/20 text-orange-300 border border-orange-500/30 mb-4">
          Expedition Reservation
        </span>
        <h1 class="text-4xl md:text-5xl font-bold mb-4">Book Your Expedition</h1>
        <p class="text-lg md:text-xl text-gray-300 max-w-2xl mx-auto">
          Select your expedition, departure batch, group size, and vehicle preference. Your reservation goes straight to our expedition operations desk.
        </p>
      </Container>
    </section>

    <section class="py-14 bg-cream-50">
      <Container>
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-10 max-w-6xl mx-auto">
          <div class="lg:col-span-2 bg-white rounded-2xl p-8 shadow-md border border-gray-100">
            <div id="booking-confirmation" class="hidden space-y-6" role="status" aria-live="polite">
              <div class="flex items-start gap-4 p-5 rounded-xl bg-emerald-50 border border-emerald-200">
                <CheckCircle2 class="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <h2 class="text-xl font-bold text-emerald-950">Reservation Request Received</h2>
                  <p class="text-sm text-emerald-800 mt-1">
                    Our expedition coordinator has logged your slot request in our booking system and will reach out on WhatsApp/phone shortly.
                  </p>
                  <p class="text-xs font-mono text-emerald-900 mt-3">
                    CRM Reference: <strong id="confirmation-ref"></strong>
                  </p>
                </div>
              </div>
              <dl id="confirmation-summary" class="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50 rounded-xl p-5 text-sm border border-gray-200"></dl>
              <div class="flex flex-wrap gap-3">
                <button
                  type="button"
                  id="book-another-btn"
                  class="px-5 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-semibold text-sm transition-colors"
                >
                  Book Another Spot
                </button>
                <a
                  href="/adventures"
                  class="px-5 py-2.5 rounded-lg border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold text-sm transition-colors"
                >
                  Explore All Expeditions
                </a>
              </div>
            </div>

            <form
              id="booking-form"
              class="space-y-6"
              data-adventures={JSON.stringify(initialBookingAdventures)}
            >
              <input type="checkbox" name="botcheck" class="hidden" style="display: none;" tabindex="-1" aria-hidden="true" autocomplete="off" />

              <div id="booking-alert" role="alert" aria-live="assertive" class="hidden p-4 rounded-lg text-sm font-medium bg-red-50 text-red-800 border border-red-200"></div>

              <div>
                <label for="booking-adventure" class="block text-sm font-medium text-gray-700 mb-2">
                  Expedition *
                </label>
                <select
                  id="booking-adventure"
                  name="adventure_slug"
                  class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500 bg-white"
                >
                  <option value="">Custom / Flexible Expedition</option>
                  {initialBookingAdventures.map((adv) => (
                    <option value={adv.slug}>
                      {adv.title} {adv.price ? `(${adv.price})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div id="booking-batch-wrapper">
                <label for="booking-batch" class="block text-sm font-medium text-gray-700 mb-2">
                  Departure Batch
                </label>
                <select
                  id="booking-batch"
                  name="batch_id"
                  class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500 bg-white"
                ></select>
              </div>

              <div id="booking-custom-date-wrapper" class="hidden">
                <label for="booking-preferred-date" class="block text-sm font-medium text-gray-700 mb-2">
                  Preferred Month / Dates (Optional)
                </label>
                <input
                  id="booking-preferred-date"
                  type="text"
                  name="preferred_date"
                  maxlength="50"
                  class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  placeholder="e.g. January 2027 or Flexible"
                />
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <label for="booking-group-size" class="block text-sm font-medium text-gray-700 mb-2">
                    Group Size (Travelers) *
                  </label>
                  <input
                    id="booking-group-size"
                    type="number"
                    name="group_size"
                    min="1"
                    max="20"
                    value="1"
                    required
                    class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  />
                </div>

                <div>
                  <label for="booking-vehicle-type" class="block text-sm font-medium text-gray-700 mb-2">
                    Vehicle Preference *
                  </label>
                  <select
                    id="booking-vehicle-type"
                    name="vehicle_type"
                    required
                    class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500 bg-white"
                  >
                    {VEHICLE_OPTIONS.map((v) => (
                      <option value={v}>{v}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label for="booking-name" class="block text-sm font-medium text-gray-700 mb-2">
                  Full Name *
                </label>
                <input
                  id="booking-name"
                  type="text"
                  name="name"
                  required
                  maxlength="100"
                  class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  placeholder="Your full name"
                />
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <label for="booking-email" class="block text-sm font-medium text-gray-700 mb-2">
                    Email Address *
                  </label>
                  <input
                    id="booking-email"
                    type="email"
                    name="email"
                    required
                    maxlength="100"
                    class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                    placeholder="you@example.com"
                  />
                </div>

                <div>
                  <label for="booking-phone" class="block text-sm font-medium text-gray-700 mb-2">
                    Phone / WhatsApp *
                  </label>
                  <input
                    id="booking-phone"
                    type="tel"
                    name="phone"
                    required
                    maxlength="30"
                    class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                    placeholder={SITE_PHONE}
                  />
                </div>
              </div>

              <div>
                <label for="booking-notes" class="block text-sm font-medium text-gray-700 mb-2">
                  Special Requests / Notes (Optional)
                </label>
                <textarea
                  id="booking-notes"
                  name="message"
                  rows="3"
                  maxlength="2000"
                  class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-orange-500"
                  placeholder="Single occupancy request, dietary preferences, convoy questions..."
                ></textarea>
              </div>

              <button
                type="submit"
                id="booking-submit-btn"
                class="w-full bg-orange-600 hover:bg-orange-700 text-white font-semibold py-3.5 px-6 rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <span id="booking-submit-text">Confirm Booking Request</span>
              </button>
            </form>
          </div>

          <aside class="space-y-6">
            <div class="bg-white rounded-2xl p-6 shadow-md border border-gray-100 space-y-4">
              <h2 class="text-xl font-bold text-gray-900">What Happens Next</h2>
              <ul class="space-y-3 text-sm text-gray-600">
                <li class="flex items-start gap-3">
                  <Calendar class="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
                  <span>Your request enters our live operations CRM linked to your chosen departure batch.</span>
                </li>
                <li class="flex items-start gap-3">
                  <Users class="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
                  <span>We verify convoy capacity, occupancy preference, and vehicle readiness with you.</span>
                </li>
                <li class="flex items-start gap-3">
                  <Car class="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
                  <span>You receive your official booking invoice & preparation pack after confirmation.</span>
                </li>
                <li class="flex items-start gap-3">
                  <ShieldCheck class="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
                  <span>Zero card storage; all advance payments are handled securely after slot confirmation.</span>
                </li>
              </ul>
            </div>

            <div class="bg-gray-900 text-white rounded-2xl p-6 shadow-md space-y-4">
              <h3 class="text-lg font-bold">Need Immediate Assistance?</h3>
              <p class="text-sm text-gray-300">
                Speak directly with our convoy desk for group bookings or vehicle rental guidance.
              </p>
              <div class="space-y-2.5 text-sm">
                <a href={`tel:${SITE_PHONE_RAW}`} class="flex items-center gap-2 text-orange-400 hover:text-orange-300 font-medium">
                  <Phone class="w-4 h-4" />
                  <span>{SITE_PHONE}</span>
                </a>
                <a
                  href={WHATSAPP_COMMUNITY_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center justify-center w-full px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition-colors"
                >
                  Join WhatsApp Community
                </a>
              </div>
            </div>
          </aside>
        </div>
      </Container>
    </section>
  </div>
</Layout>

<script>
  import {
    fetchLiveBookingAdventures,
    formatBatchOptionLabel,
    getDefaultVehicleForType,
    resolveInitialSelection,
    submitBookingToCrm,
    type BookingAdventureOption,
    type VehiclePreference,
  } from '../utils/booking';

  const form = document.getElementById('booking-form') as HTMLFormElement | null;
  const alertBox = document.getElementById('booking-alert') as HTMLDivElement | null;
  const confirmationBox = document.getElementById('booking-confirmation') as HTMLDivElement | null;
  const confirmationRef = document.getElementById('confirmation-ref') as HTMLElement | null;
  const confirmationSummary = document.getElementById('confirmation-summary') as HTMLDListElement | null;
  const bookAnotherBtn = document.getElementById('book-another-btn') as HTMLButtonElement | null;
  const adventureSelect = document.getElementById('booking-adventure') as HTMLSelectElement | null;
  const batchWrapper = document.getElementById('booking-batch-wrapper') as HTMLDivElement | null;
  const batchSelect = document.getElementById('booking-batch') as HTMLSelectElement | null;
  const customDateWrapper = document.getElementById('booking-custom-date-wrapper') as HTMLDivElement | null;
  const preferredDateInput = document.getElementById('booking-preferred-date') as HTMLInputElement | null;
  const groupSizeInput = document.getElementById('booking-group-size') as HTMLInputElement | null;
  const vehicleSelect = document.getElementById('booking-vehicle-type') as HTMLSelectElement | null;
  const submitBtn = document.getElementById('booking-submit-btn') as HTMLButtonElement | null;
  const submitText = document.getElementById('booking-submit-text') as HTMLSpanElement | null;

  const apiUrl = import.meta.env.PUBLIC_DASHBOARD_API_URL;
  let bookingAdventures: BookingAdventureOption[] = [];
  let userEditedVehicle = false;

  if (form) {
    try {
      bookingAdventures = JSON.parse(form.getAttribute('data-adventures') || '[]');
    } catch {
      bookingAdventures = [];
    }
  }

  function renderBatchOptions(selectedSlug: string, preferredBatchIdOrDate?: string) {
    if (!batchSelect || !batchWrapper || !customDateWrapper) return;
    const adv = bookingAdventures.find((a) => a.slug === selectedSlug);
    batchSelect.innerHTML = '';

    if (adv && adv.batches.length > 0) {
      adv.batches.forEach((batch) => {
        const option = document.createElement('option');
        option.value = batch.id || batch.displayLabel;
        option.setAttribute('data-label', batch.displayLabel);
        option.textContent = formatBatchOptionLabel(batch);
        if (batch.status === 'sold_out' || batch.seatsRemaining <= 0) {
          option.disabled = true;
        }
        batchSelect.appendChild(option);
      });

      const flexibleOpt = document.createElement('option');
      flexibleOpt.value = '__flexible__';
      flexibleOpt.textContent = 'Flexible / Request Alternate Date';
      batchSelect.appendChild(flexibleOpt);

      const match = adv.batches.find(
        (b) =>
          (b.id === preferredBatchIdOrDate ||
            b.displayLabel === preferredBatchIdOrDate ||
            b.startDate === preferredBatchIdOrDate) &&
          b.status !== 'sold_out'
      );
      const firstOpen = adv.batches.find((b) => b.status !== 'sold_out');
      batchSelect.value = match ? match.id || match.displayLabel : firstOpen ? firstOpen.id || firstOpen.displayLabel : '__flexible__';

      batchWrapper.classList.remove('hidden');
      if (batchSelect.value === '__flexible__') {
        customDateWrapper.classList.remove('hidden');
      } else {
        customDateWrapper.classList.add('hidden');
      }
    } else {
      batchWrapper.classList.add('hidden');
      customDateWrapper.classList.remove('hidden');
    }
  }

  function applySelection(search: string) {
    if (!adventureSelect || !vehicleSelect) return;
    const initial = resolveInitialSelection(bookingAdventures, search);
    adventureSelect.value = initial.adventureSlug;
    const adv = bookingAdventures.find((a) => a.slug === initial.adventureSlug);
    if (!userEditedVehicle && adv) {
      vehicleSelect.value = getDefaultVehicleForType(adv.type);
    }
    renderBatchOptions(initial.adventureSlug, initial.batchId || initial.batchDate);
    if (preferredDateInput && !initial.batchId && initial.batchDate) {
      preferredDateInput.value = initial.batchDate;
    }
  }

  applySelection(window.location.search);

  void fetchLiveBookingAdventures(apiUrl, bookingAdventures).then((liveOptions) => {
    const currentSlug = adventureSelect?.value || '';
    const currentBatch = batchSelect?.value || '';
    bookingAdventures = liveOptions;
    if (adventureSelect) {
      const preservedSlug = currentSlug;
      adventureSelect.innerHTML = '<option value="">Custom / Flexible Expedition</option>';
      bookingAdventures.forEach((adv) => {
        const opt = document.createElement('option');
        opt.value = adv.slug;
        opt.textContent = adv.price ? `${adv.title} (${adv.price})` : adv.title;
        adventureSelect.appendChild(opt);
      });
      adventureSelect.value = preservedSlug;
      renderBatchOptions(preservedSlug, currentBatch);
    }
  });

  adventureSelect?.addEventListener('change', () => {
    const slug = adventureSelect.value;
    const adv = bookingAdventures.find((a) => a.slug === slug);
    if (!userEditedVehicle && vehicleSelect && adv) {
      vehicleSelect.value = getDefaultVehicleForType(adv.type);
    }
    renderBatchOptions(slug);
  });

  batchSelect?.addEventListener('change', () => {
    if (!customDateWrapper) return;
    if (batchSelect.value === '__flexible__') {
      customDateWrapper.classList.remove('hidden');
    } else {
      customDateWrapper.classList.add('hidden');
    }
  });

  vehicleSelect?.addEventListener('change', () => {
    userEditedVehicle = true;
  });

  bookAnotherBtn?.addEventListener('click', () => {
    confirmationBox?.classList.add('hidden');
    form?.classList.remove('hidden');
    alertBox?.classList.add('hidden');
  });

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!alertBox || !submitBtn || !submitText) return;

    alertBox.classList.add('hidden');
    alertBox.textContent = '';

    const formData = new FormData(form);
    if (formData.get('botcheck')) {
      form.classList.add('hidden');
      if (confirmationRef) confirmationRef.textContent = 'confirmed';
      confirmationBox?.classList.remove('hidden');
      form.reset();
      return;
    }

    const selectedSlug = (adventureSelect?.value || '').trim();
    const adv = bookingAdventures.find((a) => a.slug === selectedSlug);
    const rawBatchVal = batchSelect && !batchWrapper?.classList.contains('hidden') ? batchSelect.value : '';
    const isFlexibleBatch = !rawBatchVal || rawBatchVal === '__flexible__';
    const selectedOption = batchSelect?.selectedOptions?.[0];
    const selectedBatchLabel = !isFlexibleBatch
      ? (selectedOption?.getAttribute('data-label') || rawBatchVal)
      : (preferredDateInput?.value.trim() || '');
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const batchId = !isFlexibleBatch && uuidPattern.test(rawBatchVal) ? rawBatchVal : undefined;

    const groupSize = Math.max(1, Number(groupSizeInput?.value || 1) || 1);
    const vehicleType = (vehicleSelect?.value || undefined) as VehiclePreference | undefined;
    const notes = String(formData.get('message') || '').trim();

    submitBtn.disabled = true;
    submitText.textContent = 'Submitting Reservation...';

    const result = await submitBookingToCrm(apiUrl, {
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      phone: String(formData.get('phone') || '').trim(),
      adventure_slug: selectedSlug || undefined,
      batch_id: batchId,
      batch_date: selectedBatchLabel || undefined,
      group_size: groupSize,
      vehicle_type: vehicleType,
      message: notes || undefined,
    });

    submitBtn.disabled = false;
    submitText.textContent = 'Confirm Booking Request';

    if (!result.ok) {
      alertBox.textContent = result.error;
      alertBox.classList.remove('hidden');
      return;
    }

    if (confirmationRef) {
      confirmationRef.textContent = result.leadId;
    }
    if (confirmationSummary) {
      confirmationSummary.innerHTML = '';
      const rows: Array<[string, string]> = [
        ['Expedition', adv?.title || 'Custom / Flexible Expedition'],
        ['Departure Batch', selectedBatchLabel || 'Flexible'],
        ['Group Size', `${groupSize} ${groupSize === 1 ? 'Traveler' : 'Travelers'}`],
        ['Vehicle Preference', vehicleType || 'Not specified'],
      ];
      rows.forEach(([label, val]) => {
        const div = document.createElement('div');
        const dt = document.createElement('dt');
        dt.className = 'text-xs text-gray-500 uppercase tracking-wide';
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.className = 'font-semibold text-gray-900 mt-0.5';
        dd.textContent = val;
        div.appendChild(dt);
        div.appendChild(dd);
        confirmationSummary.appendChild(div);
      });
    }

    form.classList.add('hidden');
    confirmationBox?.classList.remove('hidden');
    form.reset();
    userEditedVehicle = false;
    applySelection(window.location.search);
  });
</script>
```

- [ ] **Step 4: Update tour & timeline booking links and `.env` custom domain**

In `plus530adventure/src/pages/car-tours/[slug].astro`:
- Line 132: change `/contact?adventure=${adventure.slug}...` to `/book?adventure=${adventure.slug}${upcomingBatchDates.length > 0 ? `&batch=${encodeURIComponent(upcomingBatchDates[0])}` : ''}`
- Line 274: change `/contact?adventure=${adventure.slug}...` to `/book?adventure=${adventure.slug}${upcomingBatchDates.length > 0 ? `&batch=${encodeURIComponent(upcomingBatchDates[0])}` : ''}`

In `plus530adventure/src/pages/motorcycle-tours/[slug].astro`:
- Line 133: change `/contact?adventure=${adventure.slug}...` to `/book?adventure=${adventure.slug}${upcomingBatchDates.length > 0 ? `&batch=${encodeURIComponent(upcomingBatchDates[0])}` : ''}`
- Line 275: change `/contact?adventure=${adventure.slug}...` to `/book?adventure=${adventure.slug}${upcomingBatchDates.length > 0 ? `&batch=${encodeURIComponent(upcomingBatchDates[0])}` : ''}`

In `plus530adventure/src/pages/timeline.astro`:
- Line 150: change `/contact?adventure=${item.adventure.slug}&batch=${encodeURIComponent(item.dateStr)}` to `/book?adventure=${item.adventure.slug}&batch=${encodeURIComponent(item.dateStr)}`

In `plus530adventure/.env`:
- Update `PUBLIC_DASHBOARD_API_URL=https://dashboard.plus530adventure.com`.

- [ ] **Step 5: Run tests, build, and `verify-agentic.js`**

Run: `cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure && pnpm test && pnpm build && pnpm verify`
Expected: PASS — all Vitest tests pass, 48 static pages built (`dist/book/index.html` included), and `All Agentic Verification Checks Passed Successfully!`.

- [ ] **Step 6: Commit website changes**

```bash
cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure
git add src/pages/book.astro src/pages/car-tours/\[slug\].astro src/pages/motorcycle-tours/\[slug\].astro src/pages/timeline.astro scripts/verify-agentic.js dist/
git commit -m "feat(booking): route Book Now CTAs to dedicated CRM-only /book flow (#<issue>)"
```

---

### Task 5: Stage DB Migration, Seed & Localhost Connected to Stage DB/Env

**Files:**
- Configure (gitignored): `plus530adventure-dashboard/.env`, `plus530adventure-dashboard/.dev.vars`, `plus530adventure/.env.development.local`

- [ ] **Step 1: Retrieve Neon Stage branch (`br-nameless-credit-a1m0tpvy`) connection string safely via `neonctl` and migrate/seed Stage DB**

Run `neonctl connection-string stage --project-id odd-grass-42249482 --pooled` (without echoing secrets to logs) and execute:
- `DATABASE_URL="<stage-url>" pnpm db:migrate` (applies `0001_secret_bloodaxe.sql` to Stage)
- `DATABASE_URL="<stage-url>" pnpm db:seed` (ensures root super admin `narayan.singh.2571989@gmail.com` and adventure media/catalog are seeded on Stage)

- [ ] **Step 2: Configure localhost files to target Stage DB/env**

- Point `plus530adventure-dashboard/.env` and `plus530adventure-dashboard/.dev.vars` (gitignored) `DATABASE_URL` at the Neon **`stage`** pooled URL (`ep-rapid-hat-a1s1pv9p-pooler`), keeping Firebase, `ALLOWED_ADMIN_EMAILS`, and Sentry vars intact.
- Write `plus530adventure/.env.development.local` (gitignored) with `PUBLIC_DASHBOARD_API_URL=http://localhost:8788`.

- [ ] **Step 3: Start localhost Dashboard/API + localhost Website and verify end-to-end against Stage DB**

- Start `plus530adventure-dashboard` locally (`pnpm build && npx wrangler pages dev dist --port 8788`).
- Start `plus530adventure` locally (`pnpm dev --port 4321`).
- Verify:
  - `GET http://localhost:8788/api/health` -> `200 {"status":"ok",...}`
  - `GET http://localhost:8788/api/adventures/public` -> `200` returning Stage DB adventures/batches
  - `GET http://localhost:4321/book?adventure=rajasthan-royal-desert-dune` -> `200` with booking form
  - End-to-end booking test submission (`POST http://localhost:8788/api/leads/public` from localhost origin) -> `201`, persists in Neon `stage` DB (clean up test row afterwards or leave cleanly verified).

---

### Task 6: Deploy Stage & Production Cloudflare Pages + Sync GitHub

- [ ] **Step 1: Deploy Stage Dashboard & API (`plus530adventure-dashboard-stage`)**

Ensure Stage Cloudflare secrets include `SENTRY_DSN` if needed, build with production-mode stage Vite build, and run:
```bash
cd /Users/narayansingh/Projects/Plus530Adventure/plus530adventure-dashboard
pnpm build && npx wrangler pages deploy dist --project-name=plus530adventure-dashboard-stage --branch=main
```
Verify `https://stage.dashboard.plus530adventure.com/api/health` and `https://stage.dashboard.plus530adventure.com` return `200` serving the updated bundle.

- [ ] **Step 2: Create & deploy Stage Website (`plus530adventure-stage`)**

Create Cloudflare Pages project `plus530adventure-stage` if not present, build with `PUBLIC_DASHBOARD_API_URL=https://stage.dashboard.plus530adventure.com pnpm build`, deploy to `--project-name=plus530adventure-stage`, and verify `https://plus530adventure-stage.pages.dev/book` renders live Stage batches and has zero Web3Forms references.

- [ ] **Step 3: Deploy Production (`plus530adventure-dashboard` and `plus530adventure`) & rebuild Prod `dist/` cleanly**

- Deploy `plus530adventure-dashboard` to Cloudflare Pages (`dashboard.plus530adventure.com`).
- Build `plus530adventure` with `PUBLIC_DASHBOARD_API_URL=https://dashboard.plus530adventure.com pnpm build` + `pnpm verify`, deploy `--project-name=plus530adventure` (`plus530adventure.com`).
- Verify live `https://plus530adventure.com/book` and `https://dashboard.plus530adventure.com/api/health` (`HTTP/2 200`).
- Close the GitHub issue (`gh issue close #<issue>`) and push `plus530adventure` to `origin/main` (`git push origin main`).
- Ensure localhost servers remain running on Stage DB/env for the user's testing (if desired) and report exact URLs & test results.

---

## Self-Review Check
- **Spec coverage:** Every requirement in `2026-12-08-book-now-crm-flow-design.md` maps directly to Tasks 1–6 (`Overview.test.tsx` fix, `public.ts` extensions, `booking.ts`, `/book.astro`, tour/timeline links, Stage DB migration/seed, localhost → Stage DB/env, Cloudflare Stage & Prod rollout).
- **Placeholder scan:** No TBD/TODO; every task contains exact file paths, complete code, commands, and expected assertions.
- **Type consistency:** `BookingAdventureOption`, `BookingBatchOption`, `VehiclePreference` (`'Own 4x4' | 'Rented 4x4' | 'Motorcycle' | 'Passenger'`), and `POST /api/leads/public` payload keys (`adventure_slug`, `batch_id`, `batch_date`, `group_size`, `vehicle_type`, `message`) match across frontend, backend, and Drizzle schema.
