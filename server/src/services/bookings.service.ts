import { createHash } from 'node:crypto';

import { pool } from '@/db/pool';
import { withTransaction } from '@/db/transaction';
import { IdempotencyKeyReusedError, NotFoundError } from '@/domain/errors';
import { TERMINAL_STATUSES } from '@/domain/statusTransitions';
import {
  BOOKING_STATUSES,
  type BookingStatus,
  type BookingWithAmbulance,
  type StatusHistoryEntry,
} from '@/domain/types';
import {
  IDEMPOTENCY_KEY_CONSTRAINT,
  countBookings,
  findBookingById,
  findBookingByIdempotencyKey,
  insertBooking,
  listBookings,
} from '@/queries/bookings.db';
import { insertStatusHistory, listStatusHistory } from '@/queries/statusHistory.db';
import type { CreateBookingInput, ListBookingsQuery } from '@/validation/bookings.schema';

/** Statuses shown on the dispatcher board: everything that is not finished. */
const ACTIVE_STATUSES: BookingStatus[] = BOOKING_STATUSES.filter((s) => !TERMINAL_STATUSES.includes(s));

export type CreateBookingResult = {
  booking: BookingWithAmbulance;
  /** true when this was a retry: the booking already existed for this Idempotency-Key and nothing was created. */
  replayed: boolean;
};

/**
 * SHA-256 of the validated booking fields, in a fixed order, so the same booking always gives the
 * same hash. Stored with the Idempotency-Key to spot a key reused for a different booking.
 */
export function bookingRequestHash(input: CreateBookingInput): string {
  const canonical = JSON.stringify([
    input.patientName,
    input.phone,
    input.pickup.lat,
    input.pickup.lng,
    input.destinationHospital,
    input.priority,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}

/** pg error 23505 on the idempotency key's UNIQUE constraint: another request with this key got there first. */
function isIdempotencyKeyConflict(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    err.code === '23505' &&
    'constraint' in err &&
    err.constraint === IDEMPOTENCY_KEY_CONSTRAINT
  );
}

/** The booking already created with this key, or 422 if the key was used for a different booking. */
async function existingBookingForKey(idempotencyKey: string, requestHash: string): Promise<CreateBookingResult | null> {
  const existing = await findBookingByIdempotencyKey(pool, idempotencyKey);
  if (!existing) return null;
  if (existing.requestHash !== requestHash) throw new IdempotencyKeyReusedError();
  return { booking: existing.booking, replayed: true };
}

/**
 * Creates a booking in status 'requested' and its first history entry (null → requested).
 * Both rows are written in one transaction, so a booking never exists without its history.
 *
 * With an Idempotency-Key, a retry of the same request returns the booking it already created:
 *  1. Key seen before → return that booking (or 422 if it was for a different booking).
 *  2. Otherwise insert. If an identical request is being inserted at the same moment, the UNIQUE
 *     constraint makes this insert wait for it, then fail with 23505 → return the other request's booking.
 */
export async function createBooking(
  input: CreateBookingInput,
  idempotencyKey: string | null = null,
): Promise<CreateBookingResult> {
  const requestHash = idempotencyKey ? bookingRequestHash(input) : null;

  if (idempotencyKey && requestHash) {
    const existing = await existingBookingForKey(idempotencyKey, requestHash);
    if (existing) return existing;
  }

  try {
    const booking = await withTransaction(async (client) => {
      const created = await insertBooking(client, {
        patientName: input.patientName,
        phone: input.phone,
        pickupLat: input.pickup.lat,
        pickupLng: input.pickup.lng,
        destinationHospital: input.destinationHospital,
        priority: input.priority,
        idempotencyKey,
        requestHash,
      });
      await insertStatusHistory(client, created.id, null, 'requested');
      return created;
    });
    return { booking, replayed: false };
  } catch (err) {
    if (idempotencyKey && requestHash && isIdempotencyKeyConflict(err)) {
      const existing = await existingBookingForKey(idempotencyKey, requestHash);
      if (existing) return existing;
    }
    throw err;
  }
}

export type BookingPage = {
  data: BookingWithAmbulance[];
  page: number;
  limit: number;
  total: number;
};

export async function getBookings(query: ListBookingsQuery): Promise<BookingPage> {
  // active=true is shorthand for "every non-final status" (used by the board).
  const statuses = query.active ? ACTIVE_STATUSES : query.status;
  const filter = { statuses, priorities: query.priority };

  const [data, total] = await Promise.all([
    listBookings(pool, { ...filter, limit: query.limit, offset: (query.page - 1) * query.limit }),
    countBookings(pool, filter),
  ]);

  return { data, page: query.page, limit: query.limit, total };
}

export async function getBookingWithHistory(
  id: number,
): Promise<{ booking: BookingWithAmbulance; history: StatusHistoryEntry[] }> {
  const booking = await findBookingById(pool, id);
  if (!booking) {
    throw new NotFoundError(`Booking ${id} not found`);
  }
  const history = await listStatusHistory(pool, id);
  return { booking, history };
}
