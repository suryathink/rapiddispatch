import { useState } from 'react';

import { FleetStrip } from '@/components/fleet/FleetStrip';
import { PRIORITIES, PRIORITY_LABELS } from '@/lib/constants';
import type { Ambulance, Booking, Priority, SmsNotification } from '@/types';

import { Board } from './Board';
import styles from './BoardView.module.scss';

type Props = {
  bookings: Booking[] | null;
  bookingsLoading: boolean;
  bookingsError: Error | null;
  ambulances: Ambulance[] | null;
  ambulancesError: Error | null;
  /** The newest patient SMS for each booking id. */
  latestSmsByBooking: Map<number, SmsNotification>;
  onChanged: () => void;
};

type Filter = 'all' | Priority;

/** The Board page: fleet at the top, then the dispatch board with a priority filter. */
export function BoardView({
  bookings,
  bookingsLoading,
  bookingsError,
  ambulances,
  ambulancesError,
  latestSmsByBooking,
  onChanged,
}: Props) {
  const [filter, setFilter] = useState<Filter>('all');

  const active = bookings ?? [];
  const criticalWaiting = active.filter((b) => b.priority === 'critical' && b.status === 'requested').length;
  const shown = filter === 'all' ? active : active.filter((b) => b.priority === filter);

  let summary = `${active.length} active ${active.length === 1 ? 'booking' : 'bookings'}.`;
  if (criticalWaiting > 0) {
    summary += ` ${criticalWaiting} critical ${criticalWaiting === 1 ? 'is' : 'are'} waiting for an ambulance.`;
  }

  return (
    <div className={styles.page}>
      <FleetStrip ambulances={ambulances} bookings={active} error={ambulancesError} />

      <div className={styles.heading}>
        <div>
          <h2 className={styles.title}>Dispatch board</h2>
          <p className={styles.subtitle}>{summary}</p>
        </div>

        <div className={styles.filter} role="group" aria-label="Filter by priority">
          {(['all', ...PRIORITIES] as Filter[]).map((option) => (
            <button key={option} type="button" aria-pressed={filter === option} onClick={() => setFilter(option)}>
              {option === 'all' ? 'All' : PRIORITY_LABELS[option]}
            </button>
          ))}
        </div>
      </div>

      {bookingsLoading ? (
        <p className={styles.status}>Loading bookings…</p>
      ) : bookingsError && !bookings ? (
        <p className={styles.status} role="alert">
          Could not load bookings: {bookingsError.message}
        </p>
      ) : (
        <Board bookings={shown} latestSmsByBooking={latestSmsByBooking} onChanged={onChanged} />
      )}
    </div>
  );
}
