import { setLockTimeout } from '../db/locks';
import { withTransaction } from '../db/transaction';
import { etaMinutes } from '../domain/distance';
import { buildBookingEventPayload } from '../domain/events';
import { ConflictError, NotFoundError } from '../domain/errors';
import type { BookingWithAmbulance } from '../domain/types';
import { findBestAvailableAmbulanceForUpdate, markAmbulanceBusy } from '../queries/ambulances.db';
import { findBookingById, findBookingByIdForUpdate, setBookingAssigned } from '../queries/bookings.db';
import { insertOutboxEvent } from '../queries/outbox.db';
import { insertStatusHistory } from '../queries/statusHistory.db';

/**
 * Assigns the best free ambulance to a requested booking, all in ONE short transaction.
 *
 * How double assignment is prevented when dispatchers click "assign" at the same moment:
 *  1. Same booking twice: the booking row is locked (FOR UPDATE). The second request waits,
 *     then sees status 'assigned' and gets 409 BOOKING_NOT_ASSIGNABLE.
 *  2. Different bookings, same nearest ambulance: the ambulance row is locked with
 *     FOR UPDATE SKIP LOCKED, so the second request skips it and takes the next best one
 *     (or gets 409 NO_AMBULANCE_AVAILABLE if none is left).
 *  3. Safety net: a partial unique index on bookings(ambulance_id) for active statuses makes
 *     a double assignment impossible at the database level even if this code had a bug.
 *
 * The 'booking.assigned' event is written to the outbox in the same transaction (see outboxRelay.ts).
 *
 * Lock order is always booking first, then ambulance (the status flow does the same),
 * so two transactions can never deadlock waiting on each other.
 */
export async function assignAmbulance(bookingId: string): Promise<BookingWithAmbulance> {
  return withTransaction(async (client) => {
    await setLockTimeout(client);

    const booking = await findBookingByIdForUpdate(client, bookingId);
    if (!booking) {
      throw new NotFoundError(`Booking ${bookingId} not found`);
    }
    if (booking.status !== 'requested') {
      throw new ConflictError(
        `Booking is ${booking.status}; only requested bookings can be assigned an ambulance`,
        'BOOKING_NOT_ASSIGNABLE',
      );
    }

    const match = await findBestAvailableAmbulanceForUpdate(client, {
      priority: booking.priority,
      lat: booking.pickupLat,
      lng: booking.pickupLng,
    });
    if (!match) {
      throw new ConflictError('No ambulance is available right now. Please retry shortly.', 'NO_AMBULANCE_AVAILABLE');
    }

    const marked = await markAmbulanceBusy(client, match.ambulance.id);
    if (!marked) {
      // Should be impossible while we hold the row lock; fail loudly rather than double-book.
      throw new ConflictError('Selected ambulance is no longer available. Please retry.');
    }

    await setBookingAssigned(client, bookingId, match.ambulance.id, etaMinutes(match.distanceKm));
    await insertStatusHistory(client, bookingId, 'requested', 'assigned');

    // Re-read with the ambulance joined, inside the same transaction, for the response and the event.
    const updated = (await findBookingById(client, bookingId))!;

    // Same transaction as the assignment: the SMS event exists if and only if the assignment commits.
    await insertOutboxEvent(client, 'booking.assigned', buildBookingEventPayload(updated));
    return updated;
  });
}
