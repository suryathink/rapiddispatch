import type { BookingStatus } from './types';

/**
 * The single source of truth for booking status rules.
 *
 *   requested → assigned → en_route → at_pickup → to_hospital → completed
 *
 * Cancelling is allowed from any status before to_hospital.
 * completed and cancelled are final.
 */
export const TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = {
  requested: ['assigned', 'cancelled'],
  assigned: ['en_route', 'cancelled'],
  en_route: ['at_pickup', 'cancelled'],
  at_pickup: ['to_hospital', 'cancelled'],
  to_hospital: ['completed'],
  completed: [],
  cancelled: [],
};

/** Statuses during which the booking holds an ambulance. */
export const ACTIVE_WITH_AMBULANCE: readonly BookingStatus[] = ['assigned', 'en_route', 'at_pickup', 'to_hospital'];

/** Final statuses: the booking can no longer change and its ambulance is released. */
export const TERMINAL_STATUSES: readonly BookingStatus[] = ['completed', 'cancelled'];

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * Moves a client may request through PATCH /bookings/:id/status.
 * 'assigned' is left out because it is only reachable through POST /bookings/:id/assign,
 * which also picks the ambulance. The frontend renders its buttons from this list.
 */
export function allowedTransitions(from: BookingStatus): BookingStatus[] {
  return TRANSITIONS[from].filter((s) => s !== 'assigned');
}

export function isTerminal(status: BookingStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
