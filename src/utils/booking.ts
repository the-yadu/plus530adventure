import type { Adventure, AdventureType } from '../data/adventures';
import type { ApiAdventure, ApiBatch } from './adventures-data';
import { getUpcomingBatchDates, parseBatchDate } from './dates';

/** Supported vehicle preferences matching the CRM public leads API enum. */
export type VehiclePreference = 'Own 4x4' | 'Rented 4x4' | 'Motorcycle' | 'Passenger';

/** Ordered list of selectable vehicle preferences in the booking UI. */
export const VEHICLE_OPTIONS: readonly VehiclePreference[] = [
  'Own 4x4',
  'Rented 4x4',
  'Motorcycle',
  'Passenger',
] as const;

/** Normalized batch option displayed on the /book reservation form. */
export interface BookingBatchOption {
  id: string;
  displayLabel: string;
  startDate: string;
  status: string;
  seatsTotal: number;
  seatsBooked: number;
  seatsRemaining: number;
}

/** Normalized expedition option with upcoming batches for the /book reservation form. */
export interface BookingAdventureOption {
  slug: string;
  title: string;
  type: AdventureType;
  price: string;
  batches: BookingBatchOption[];
}

/** Payload sent exclusively to POST /api/leads/public when submitting a booking. */
export interface BookingSubmissionPayload {
  name: string;
  email: string;
  phone: string;
  adventure_slug?: string;
  batch_id?: string;
  batch_date?: string;
  preferred_date?: string;
  group_size: number;
  vehicle_type?: VehiclePreference;
  message?: string;
}

/** Result of submitting a booking request to the CRM API. */
export type BookingSubmissionResult =
  | { ok: true; leadId: string }
  | { ok: false; status?: number; error: string };

const INACTIVE_BATCH_STATUSES = new Set(['cancelled', 'completed']);

/** Infers the default vehicle preference from the adventure's tour type. */
export function getDefaultVehicleForType(type?: AdventureType | string): VehiclePreference {
  if (type === 'motorcycle') return 'Motorcycle';
  if (type === 'hiking') return 'Passenger';
  return 'Own 4x4';
}

function isBatchUpcoming(batch: BookingBatchOption, referenceDate: Date): boolean {
  const dateToCheck = parseBatchDate(batch.startDate) ? batch.startDate : batch.displayLabel;
  return getUpcomingBatchDates([dateToCheck], referenceDate).length > 0;
}

function isBatchBookable(batch: BookingBatchOption): boolean {
  return batch.status !== 'sold_out' && batch.seatsRemaining > 0;
}

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

function toBookingBatch(batch: ApiBatch): BookingBatchOption | null {
  if (!batch || typeof batch !== 'object') return null;
  const status = String(batch.status || 'open').trim().toLowerCase();
  if (INACTIVE_BATCH_STATUSES.has(status)) return null;

  const displayLabel = String(batch.displayLabel || batch.startDate || '').trim();
  const startDate = String(batch.startDate || displayLabel).trim();
  if (!displayLabel) return null;

  const seatsTotal =
    typeof batch.seatsTotal === 'number' && Number.isFinite(batch.seatsTotal)
      ? batch.seatsTotal
      : 10;
  const seatsBooked =
    typeof batch.seatsBooked === 'number' && Number.isFinite(batch.seatsBooked)
      ? batch.seatsBooked
      : 0;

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

/**
 * Normalizes live API adventures or static Adventure entries into booking options,
 * preserving upcoming open/filling_fast/sold_out batches and excluding inactive/past ones.
 */
export function normalizeBookingAdventures(
  rawList: Array<ApiAdventure | Adventure>,
  referenceDate: Date = new Date()
): BookingAdventureOption[] {
  if (!Array.isArray(rawList)) return [];

  return rawList
    .filter((item): item is ApiAdventure | Adventure =>
      Boolean(item && typeof item === 'object' && item.slug)
    )
    .map((item) => {
      const apiBatches = (item as ApiAdventure).batches;
      let batches: BookingBatchOption[] = [];

      if (Array.isArray(apiBatches) && apiBatches.length > 0) {
        batches = apiBatches
          .map(toBookingBatch)
          .filter((b): b is BookingBatchOption => b !== null)
          .filter((b) => isBatchUpcoming(b, referenceDate));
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

/** Formats a batch option label with availability status and remaining seat count. */
export function formatBatchOptionLabel(batch: BookingBatchOption): string {
  if (!isBatchBookable(batch)) {
    return `${batch.displayLabel} — Sold Out`;
  }
  const seatWord = batch.seatsRemaining === 1 ? 'seat' : 'seats';
  if (batch.status === 'filling_fast') {
    return `${batch.displayLabel} — Filling Fast (${batch.seatsRemaining} ${seatWord} left)`;
  }
  return `${batch.displayLabel} — ${batch.seatsRemaining} ${seatWord} left`;
}

/**
 * Resolves the initial adventure and departure batch from URL query parameters,
 * matching batches by id, displayLabel, or startDate while skipping sold-out batches.
 */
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

  const matchesBatchParam = (b: BookingBatchOption) =>
    b.id === rawBatch || b.displayLabel === rawBatch || b.startDate === rawBatch;

  const matchedAny = rawBatch ? adventure.batches.find(matchesBatchParam) : undefined;
  const matchedBookable =
    (matchedAny && isBatchBookable(matchedAny) ? matchedAny : undefined) ||
    adventure.batches.find(isBatchBookable);

  if (matchedBookable) {
    return {
      adventureSlug: adventure.slug,
      batchId: matchedBookable.id,
      batchDate: matchedBookable.displayLabel,
    };
  }

  return {
    adventureSlug: adventure.slug,
    batchId: '',
    batchDate: matchedAny ? '' : rawBatch,
  };
}

/**
 * Hydrates live adventure and batch seat availability from /api/adventures/public,
 * falling back cleanly to the provided static options on configuration or network issues.
 */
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
    const signal = createTimeoutSignal(4000);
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

/**
 * Submits a reservation request strictly to the Dashboard CRM /api/leads/public endpoint.
 * Never sends email via Web3Forms.
 */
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
    const signal = createTimeoutSignal(8000);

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
