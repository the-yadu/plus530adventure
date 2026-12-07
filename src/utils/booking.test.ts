import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  VEHICLE_OPTIONS,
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

  it('exports supported CRM vehicle preference options', () => {
    expect(VEHICLE_OPTIONS).toEqual(['Own 4x4', 'Rented 4x4', 'Motorcycle', 'Passenger']);
  });

  it('infers default vehicle preference from adventure type', () => {
    expect(getDefaultVehicleForType('motorcycle')).toBe('Motorcycle');
    expect(getDefaultVehicleForType('car')).toBe('Own 4x4');
    expect(getDefaultVehicleForType('hiking')).toBe('Passenger');
    expect(getDefaultVehicleForType(undefined)).toBe('Own 4x4');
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
            id: 'b-fast',
            displayLabel: '18th Dec 2026',
            startDate: '2026-12-18',
            status: 'filling_fast',
            seatsTotal: 10,
            seatsBooked: 9,
          },
          {
            id: 'b-sold',
            displayLabel: '20th Dec 2026',
            startDate: '2026-12-20',
            status: 'sold_out',
            seatsTotal: 10,
            seatsBooked: 12,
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
          {
            id: 'b-completed',
            displayLabel: '28th Dec 2026',
            startDate: '2026-12-28',
            status: 'completed',
            seatsTotal: 10,
            seatsBooked: 10,
          },
        ],
      },
    ];

    const normalized = normalizeBookingAdventures(apiPayload, refDate);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].batches.map((b) => b.id)).toEqual(['b-open', 'b-fast', 'b-sold']);
    expect(normalized[0].batches[0].seatsRemaining).toBe(6);
    expect(normalized[0].batches[1].seatsRemaining).toBe(1);
    expect(normalized[0].batches[2].seatsRemaining).toBe(0);
  });

  it('normalizes static adventures using upcoming nextBatchDates when batches are absent', () => {
    const refDate = new Date('2026-12-08T00:00:00Z');
    const normalized = normalizeBookingAdventures(
      [
        {
          id: 'static-1',
          slug: 'zanskar-trail',
          type: 'motorcycle',
          title: 'Zanskar Trail',
          description: 'Desc',
          longDescription: 'Long',
          duration: '10 Days',
          difficulty: 'Challenging',
          price: '₹65,000',
          image: '/img.jpg',
          backgroundImage: '/bg.jpg',
          nextBatchDates: ['01st Nov 2026', '20th Jan 2027'],
          highlights: [],
          included: [],
          itinerary: [],
        },
      ],
      refDate
    );

    expect(normalized).toHaveLength(1);
    expect(normalized[0].type).toBe('motorcycle');
    expect(normalized[0].batches).toEqual([
      {
        id: '',
        displayLabel: '20th Jan 2027',
        startDate: '20th Jan 2027',
        status: 'open',
        seatsTotal: 10,
        seatsBooked: 0,
        seatsRemaining: 10,
      },
    ]);
  });

  it('formats batch option labels with remaining seats, singular/plural grammar, and sold-out state', () => {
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
        id: 'b1b',
        displayLabel: '16th Dec 2026',
        startDate: '2026-12-16',
        status: 'open',
        seatsTotal: 10,
        seatsBooked: 9,
        seatsRemaining: 1,
      })
    ).toBe('16th Dec 2026 — 1 seat left');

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
        id: 'b2b',
        displayLabel: '21st Dec 2026',
        startDate: '2026-12-21',
        status: 'filling_fast',
        seatsTotal: 10,
        seatsBooked: 9,
        seatsRemaining: 1,
      })
    ).toBe('21st Dec 2026 — Filling Fast (1 seat left)');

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

    expect(
      formatBatchOptionLabel({
        id: 'b4',
        displayLabel: '26th Dec 2026',
        startDate: '2026-12-26',
        status: 'open',
        seatsTotal: 10,
        seatsBooked: 10,
        seatsRemaining: 0,
      })
    ).toBe('26th Dec 2026 — Sold Out');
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

    expect(
      resolveInitialSelection(
        options,
        '?adventure=rajasthan-royal-desert-dune&batch=15th%20Dec%202026'
      )
    ).toEqual({
      adventureSlug: 'rajasthan-royal-desert-dune',
      batchId: 'b-1',
      batchDate: '15th Dec 2026',
    });

    expect(
      resolveInitialSelection(options, '?adventure=rajasthan-royal-desert-dune&batch=b-1')
    ).toEqual({
      adventureSlug: 'rajasthan-royal-desert-dune',
      batchId: 'b-1',
      batchDate: '15th Dec 2026',
    });

    expect(
      resolveInitialSelection(options, '?adventure=rajasthan-royal-desert-dune&batch=2026-12-15')
    ).toEqual({
      adventureSlug: 'rajasthan-royal-desert-dune',
      batchId: 'b-1',
      batchDate: '15th Dec 2026',
    });
  });

  it('skips sold_out batches in resolveInitialSelection and preserves preferred_date fallback when no open batches exist', () => {
    const options: BookingAdventureOption[] = [
      {
        slug: 'spiti-winter',
        title: 'Spiti Winter',
        type: 'car',
        price: '₹95,000',
        batches: [
          {
            id: 'b-sold',
            displayLabel: '10th Jan 2027',
            startDate: '2027-01-10',
            status: 'sold_out',
            seatsTotal: 10,
            seatsBooked: 10,
            seatsRemaining: 0,
          },
          {
            id: 'b-open',
            displayLabel: '24th Jan 2027',
            startDate: '2027-01-24',
            status: 'open',
            seatsTotal: 10,
            seatsBooked: 2,
            seatsRemaining: 8,
          },
        ],
      },
      {
        slug: 'ladakh-custom',
        title: 'Ladakh Custom',
        type: 'car',
        price: '₹1,10,000',
        batches: [],
      },
    ];

    expect(resolveInitialSelection(options, '?adventure=spiti-winter')).toEqual({
      adventureSlug: 'spiti-winter',
      batchId: 'b-open',
      batchDate: '24th Jan 2027',
    });

    expect(resolveInitialSelection(options, '?adventure=spiti-winter&batch=b-sold')).toEqual({
      adventureSlug: 'spiti-winter',
      batchId: 'b-open',
      batchDate: '24th Jan 2027',
    });

    expect(resolveInitialSelection(options, '?adventure=ladakh-custom&batch=March%202027')).toEqual({
      adventureSlug: 'ladakh-custom',
      batchId: '',
      batchDate: 'March 2027',
    });

    expect(resolveInitialSelection(options, '?adventure=unknown-slug&batch=April%202027')).toEqual({
      adventureSlug: '',
      batchId: '',
      batchDate: 'April 2027',
    });
  });

  it('fetches live adventures from /api/adventures/public and falls back on missing url or failure', async () => {
    const fallback: BookingAdventureOption[] = [
      {
        slug: 'fallback-trip',
        title: 'Fallback Trip',
        type: 'car',
        price: '₹10,000',
        batches: [],
      },
    ];

    const noUrlFetch = vi.fn();
    expect(await fetchLiveBookingAdventures(undefined, fallback, noUrlFetch)).toEqual(fallback);
    expect(noUrlFetch).not.toHaveBeenCalled();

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

    const serverErrorFetch = vi.fn().mockResolvedValue(new Response('Error', { status: 500 }));
    expect(
      await fetchLiveBookingAdventures(
        'https://dashboard.plus530adventure.com',
        fallback,
        serverErrorFetch
      )
    ).toEqual(fallback);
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

  it('supports preferred_date fallback when expedition has no open batches', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, leadId: 'lead-flex' }), { status: 201 })
    );

    const result = await submitBookingToCrm(
      'https://dashboard.plus530adventure.com',
      {
        name: 'Meera Nair',
        email: 'meera@example.com',
        phone: '9876543210',
        adventure_slug: 'ladakh-custom',
        preferred_date: 'March 2027',
        group_size: 3,
        vehicle_type: 'Rented 4x4',
      },
      fetchMock
    );

    expect(result).toEqual({ ok: true, leadId: 'lead-flex' });
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({
      name: 'Meera Nair',
      email: 'meera@example.com',
      phone: '9876543210',
      adventure_slug: 'ladakh-custom',
      preferred_date: 'March 2027',
      group_size: 3,
      vehicle_type: 'Rented 4x4',
    });
  });

  it('returns clear error message on 409 conflict, missing apiUrl, or network failure', async () => {
    const unusedFetch = vi.fn();
    const missingUrlResult = await submitBookingToCrm(
      '   ',
      {
        name: 'Aarav',
        email: 'aarav@example.com',
        phone: '9876543210',
        group_size: 1,
      },
      unusedFetch
    );
    expect(missingUrlResult.ok).toBe(false);
    if (!missingUrlResult.ok) {
      expect(missingUrlResult.error).toBeTruthy();
    }
    expect(unusedFetch).not.toHaveBeenCalled();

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

    const networkErrorFetch = vi.fn().mockRejectedValue(new Error('Failed to fetch'));
    const networkResult = await submitBookingToCrm(
      'https://dashboard.plus530adventure.com',
      {
        name: 'Aarav',
        email: 'aarav@example.com',
        phone: '9876543210',
        group_size: 1,
      },
      networkErrorFetch
    );
    expect(networkResult.ok).toBe(false);
    if (!networkResult.ok) {
      expect(networkResult.error).toContain('Unable to reach our booking system');
    }
  });
});
