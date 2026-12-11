import { useCallback, useEffect, useRef, useState } from 'react';

export type PollingState<T> = {
  data: T | null;
  /** The last error. Previous data is kept, so the board stays usable while the API is unreachable. */
  error: Error | null;
  /** True only until the first response (success or error). */
  isLoading: boolean;
  lastUpdated: Date | null;
  /** Fetch now (e.g. right after a mutation) and restart the interval. */
  refetch: () => void;
};

/**
 * Calls fetcher every intervalMs and returns the latest result.
 *
 * - Uses a setTimeout chain, not setInterval, so a slow request never overlaps the next one.
 * - Each run aborts the previous in-flight request, so a stale response can never overwrite a newer one.
 * - Pauses while the tab is hidden and fetches immediately when it becomes visible again.
 */
export function usePolling<T>(fetcher: (signal: AbortSignal) => Promise<T>, intervalMs: number): PollingState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // The latest fetcher, read at call time so a new fetcher does not restart the loop.
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  // Set by the effect below; lets refetch() trigger a run of the current loop.
  const runNowRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let timer: number | undefined;
    let controller: AbortController | null = null;

    function stop() {
      window.clearTimeout(timer);
      controller?.abort();
    }

    async function run() {
      stop();
      const current = new AbortController();
      controller = current;

      try {
        const result = await fetcherRef.current(current.signal);
        if (current.signal.aborted) return;
        setData(result);
        setError(null);
        setLastUpdated(new Date());
      } catch (err) {
        if (current.signal.aborted) return; // replaced by a newer run, or unmounted
        setError(err instanceof Error ? err : new Error(String(err)));
      }

      setIsLoading(false);
      if (!document.hidden) {
        timer = window.setTimeout(() => void run(), intervalMs);
      }
    }

    function onVisibilityChange() {
      if (document.hidden) stop();
      else void run();
    }

    runNowRef.current = () => void run();
    void run();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stop();
    };
  }, [intervalMs]);

  const refetch = useCallback(() => runNowRef.current(), []);

  return { data, error, isLoading, lastUpdated, refetch };
}
