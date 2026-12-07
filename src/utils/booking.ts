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
  hasLiveAvailability?: boolean;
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

function getBatchSortTime(batch: BookingBatchOption): number {
  return (
    parseBatchDate(batch.startDate)?.getTime() ??
    parseBatchDate(batch.displayLabel)?.getTime() ??
    Number.MAX_SAFE_INTEGER
  );
}

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

function resolveFetch(fetchImpl?: typeof fetch): typeof fetch {
  return fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
}

function toBookingBatch(batch: ApiBatch): BookingBatchOption | null {
  if (!batch || typeof batch !== 'object') return null;
  const rawStatus = typeof batch.status === 'string' ? batch.status.trim().toLowerCase() : '';
  const status = rawStatus || 'open';
  if (INACTIVE_BATCH_STATUSES.has(status)) return null;

  const rawDisplayLabel = typeof batch.displayLabel === 'string' ? batch.displayLabel.trim() : '';
  const rawStartDate = typeof batch.startDate === 'string' ? batch.startDate.trim() : '';
  const displayLabel = rawDisplayLabel || rawStartDate;
  const startDate = rawStartDate || displayLabel;
  if (!displayLabel) return null;

  const id = typeof batch.id === 'string' ? batch.id.trim() : String(batch.id || '').trim();
  const seatsTotal =
    typeof batch.seatsTotal === 'number' && Number.isFinite(batch.seatsTotal)
      ? Math.max(0, batch.seatsTotal)
      : 10;
  const seatsBooked =
    typeof batch.seatsBooked === 'number' && Number.isFinite(batch.seatsBooked)
      ? Math.max(0, batch.seatsBooked)
      : 0;

  return {
    id,
    displayLabel,
    startDate,
    status,
    seatsTotal,
    seatsBooked,
    seatsRemaining: Math.max(0, seatsTotal - seatsBooked),
    hasLiveAvailability: true,
  };
}

/**
 * Normalizes live API adventures or static Adventure entries into booking options,
 * preserving upcoming open/filling_fast/sold_out batches sorted chronologically and excluding inactive/past ones.
 */
export function normalizeBookingAdventures(
  rawList: Array<ApiAdventure | Adventure>,
  referenceDate: Date = new Date()
): BookingAdventureOption[] {
  if (!Array.isArray(rawList)) return [];

  return rawList
    .filter((item): item is ApiAdventure | Adventure =>
      Boolean(item && typeof item === 'object' && typeof item.slug === 'string' && item.slug.trim().length > 0)
    )
    .map((item) => {
      const apiBatches = (item as ApiAdventure).batches;
      let batches: BookingBatchOption[] = [];

      if (Array.isArray(apiBatches) && apiBatches.length > 0) {
        batches = apiBatches
          .map(toBookingBatch)
          .filter((b): b is BookingBatchOption => b !== null)
          .filter((b) => isBatchUpcoming(b, referenceDate))
          .sort((a, b) => getBatchSortTime(a) - getBatchSortTime(b));
      } else if (Array.isArray(item.nextBatchDates)) {
        const validDates = item.nextBatchDates
          .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
          .map((d) => d.trim());
        batches = getUpcomingBatchDates(validDates, referenceDate)
          .map((label) => ({
            id: '',
            displayLabel: label,
            startDate: label,
            status: 'open',
            seatsTotal: 10,
            seatsBooked: 0,
            seatsRemaining: 10,
            hasLiveAvailability: false,
          }))
          .sort((a, b) => getBatchSortTime(a) - getBatchSortTime(b));
      }

      const rawType = String(item.type || 'car');
      const advType: AdventureType =
        rawType === 'motorcycle' || rawType === 'hiking' ? rawType : 'car';
      const slug = item.slug.trim();

      return {
        slug,
        title: String(item.title || slug).trim() || slug,
        type: advType,
        price: String(item.price || ''),
        batches,
      };
    });
}

/** Formats a batch option label with availability status and remaining seat count when live data is available. */
export function formatBatchOptionLabel(batch: BookingBatchOption): string {
  if (batch.hasLiveAvailability === false) {
    return batch.displayLabel;
  }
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
  fetchImpl?: typeof fetch,
  referenceDate: Date = new Date()
): Promise<BookingAdventureOption[]> {
  if (!apiUrl || !apiUrl.trim()) {
    return fallback;
  }

  try {
    const doFetch = resolveFetch(fetchImpl);
    const cleanUrl = apiUrl.trim().replace(/\/+$/, '');
    const signal = createTimeoutSignal(4000);
    const response = await doFetch(`${cleanUrl}/api/adventures/public`, { signal });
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

function cleanOptionalField(value?: string): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || undefined;
}

/**
 * Submits a reservation request strictly to the Dashboard CRM /api/leads/public endpoint.
 * Never sends email via Web3Forms.
 */
export async function submitBookingToCrm(
  apiUrl: string | undefined,
  payload: BookingSubmissionPayload,
  fetchImpl?: typeof fetch
): Promise<BookingSubmissionResult> {
  if (!apiUrl || !apiUrl.trim()) {
    return {
      ok: false,
      error: 'Booking service URL is not configured. Please reach out on WhatsApp or phone.',
    };
  }

  try {
    const doFetch = resolveFetch(fetchImpl);
    const cleanUrl = apiUrl.trim().replace(/\/+$/, '');
    const signal = createTimeoutSignal(8000);

    const normalizedPayload: BookingSubmissionPayload = {
      name: String(payload.name ?? '').trim(),
      email: String(payload.email ?? '').trim(),
      phone: String(payload.phone ?? '').trim(),
      adventure_slug: cleanOptionalField(payload.adventure_slug),
      batch_id: cleanOptionalField(payload.batch_id),
      batch_date: cleanOptionalField(payload.batch_date),
      preferred_date: cleanOptionalField(payload.preferred_date),
      group_size: payload.group_size,
      vehicle_type: cleanOptionalField(payload.vehicle_type) as VehiclePreference | undefined,
      message: cleanOptionalField(payload.message),
    };

    const response = await doFetch(`${cleanUrl}/api/leads/public`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(normalizedPayload),
      signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      leadId?: string;
      error?: string;
      details?: Array<{ message?: string }>;
    };

    if (response.ok && data.leadId) {
      return { ok: true, leadId: data.leadId };
    }

    const detailMsg = Array.isArray(data.details)
      ? data.details
          .map((d) => (d && typeof d.message === 'string' ? d.message.trim() : ''))
          .filter(Boolean)
          .join('; ')
      : '';

    return {
      ok: false,
      status: response.status,
      error: detailMsg || data.error || 'Could not save your booking request. Please try again.',
    };
  } catch {
    return {
      ok: false,
      error: 'Unable to reach our booking system right now. Please try again or contact us on WhatsApp.',
    };
  }
}
