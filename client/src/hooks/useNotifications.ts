import { api } from '@/lib/api';
import { NOTIFICATIONS_POLL_MS } from '@/lib/constants';
import type { SmsNotification } from '@/types';

import { type PollingState, usePolling } from './usePolling';

const fetchNotifications = async (signal: AbortSignal): Promise<SmsNotification[]> =>
  (await api.listNotifications(signal)).data;

/** The newest patient SMS (sent or on their way), polled like the board so new sends show up within seconds. */
export function useNotifications(): PollingState<SmsNotification[]> {
  return usePolling(fetchNotifications, NOTIFICATIONS_POLL_MS);
}
