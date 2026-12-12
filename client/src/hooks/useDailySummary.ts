import { useCallback, useEffect } from 'react';

import { api } from '@/lib/api';
import { SUMMARY_POLL_MS } from '@/lib/constants';
import type { DailySummary } from '@/types';

import { type PollingState, usePolling } from './usePolling';

/** Polls the daily summary for `date` (YYYY-MM-DD) and fetches again straight away when the date changes. */
export function useDailySummary(date: string): PollingState<DailySummary> {
  const fetchSummary = useCallback((signal: AbortSignal) => api.getDailySummary(date, signal), [date]);
  const polling = usePolling(fetchSummary, SUMMARY_POLL_MS);

  // usePolling always calls the latest fetcher, but would otherwise wait for its next tick.
  const { refetch } = polling;
  useEffect(() => {
    refetch();
  }, [date, refetch]);

  return polling;
}
