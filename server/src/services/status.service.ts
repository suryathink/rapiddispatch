import { setLockTimeout } from '../db/locks';
import { withTransaction } from '../db/transaction';
import { ConflictError, NotFoundError } from '../domain/errors';
import { buildBookingEventPayload } from '../domain/events';
import { allowedTransitions, canTransition, isTerminal } from '../domain/statusTransitions';
import type { BookingStatus, BookingWithAmbulance } from '../domain/types';
import { markAmbulanceAvailable } from '../queries/ambulances.db';
import { findBookingById, findBookingByIdForUpdate, setBookingStatus } from '../queries/bookings.db';
import { insertOutboxEvent } from '../queries/outbox.db';
import { insertStatusHistory } from '../queries/statusHistory.db';

/**
 * Moves a booking to its next status, in ONE transaction:
 *   lock booking → check the move → update status → write history → free the ambulance if finished
 *   → on completed, write a 'booking.completed' event to the outbox.
 *
 * The booking row lock serialises competing requests (a double click, or one dispatcher cancelling
 * while another completes): the second request waits, sees the new status and gets a 409.
 * Lock order matches the assign flow (booking first, then ambulance), so the two cannot deadlock.
 */
export async function updateStatus(bookingId: string, target: BookingStatus): Promise<BookingWithAmbulance> {
  return withTransaction(async (client) => {
    await setLockTimeout(client);

    const booking = await findBookingByIdForUpdate(client, bookingId);
    if (!booking) {
      throw new NotFoundError(`Booking ${bookingId} not found`);
    }

    if (target === 'assigned') {
      // Assigning also picks an ambulance, so it has its own endpoint.
      throw new ConflictError(
        `Use POST /api/bookings/${bookingId}/assign to assign an ambulance`,
        'INVALID_TRANSITION',
      );
    }

    if (!canTransition(booking.status, target)) {
      const allowed = allowedTransitions(booking.status);
      throw new ConflictError(
        `Cannot move booking from ${booking.status} to ${target}. ` +
          (allowed.length > 0 ? `Allowed: ${allowed.join(', ')}.` : `${booking.status} is a final status.`),
        'INVALID_TRANSITION',
      );
    }

    await setBookingStatus(client, bookingId, target);
    await insertStatusHistory(client, bookingId, booking.status, target);

    // completed or cancelled: the ambulance (if one was assigned) is free for the next call.
    if (isTerminal(target) && booking.ambulanceId) {
      await markAmbulanceAvailable(client, booking.ambulanceId);
    }

    const updated = (await findBookingById(client, bookingId))!;

    // The patient is notified when the trip completes; the event commits with the status change.
    if (target === 'completed') {
      await insertOutboxEvent(client, 'booking.completed', buildBookingEventPayload(updated));
    }
    return updated;
  });
}
