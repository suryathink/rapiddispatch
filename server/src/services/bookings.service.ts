import { pool } from '@/db/pool';
import { withTransaction } from '@/db/transaction';
import { NotFoundError } from '@/domain/errors';
import { TERMINAL_STATUSES } from '@/domain/statusTransitions';
import {
  BOOKING_STATUSES,
  type BookingStatus,
  type BookingWithAmbulance,
  type StatusHistoryEntry,
} from '@/domain/types';
import { countBookings, findBookingById, insertBooking, listBookings } from '@/queries/bookings.db';
import { insertStatusHistory, listStatusHistory } from '@/queries/statusHistory.db';
import type { CreateBookingInput, ListBookingsQuery } from '@/validation/bookings.schema';

/** Statuses shown on the dispatcher board: everything that is not finished. */
const ACTIVE_STATUSES: BookingStatus[] = BOOKING_STATUSES.filter((s) => !TERMINAL_STATUSES.includes(s));

/**
 * Creates a booking in status 'requested' and its first history entry (null → requested).
 * Both rows are written in one transaction, so a booking never exists without its history.
 */
export async function createBooking(input: CreateBookingInput): Promise<BookingWithAmbulance> {
  return withTransaction(async (client) => {
    const booking = await insertBooking(client, {
      patientName: input.patientName,
      phone: input.phone,
      pickupLat: input.pickup.lat,
      pickupLng: input.pickup.lng,
      destinationHospital: input.destinationHospital,
      priority: input.priority,
    });
    await insertStatusHistory(client, booking.id, null, 'requested');
    return booking;
  });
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
  id: string,
): Promise<{ booking: BookingWithAmbulance; history: StatusHistoryEntry[] }> {
  const booking = await findBookingById(pool, id);
  if (!booking) {
    throw new NotFoundError(`Booking ${id} not found`);
  }
  const history = await listStatusHistory(pool, id);
  return { booking, history };
}
