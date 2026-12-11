import { api } from '../lib/api';
import { BOOKINGS_POLL_MS } from '../lib/constants';
import type { Booking } from '../types';
import { usePolling, type PollingState } from './usePolling';

const fetchActiveBookings = async (signal: AbortSignal): Promise<Booking[]> =>
  (await api.listActiveBookings(signal)).data;

/** Active bookings for the board, refreshed every few seconds. */
export function useBookings(): PollingState<Booking[]> {
  return usePolling(fetchActiveBookings, BOOKINGS_POLL_MS);
}
