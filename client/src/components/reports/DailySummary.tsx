import { STATUS_LABELS } from '@/lib/constants';
import type { Ambulance, AmbulanceType, BookingStatus, DailySummary as Summary } from '@/types';

import styles from './DailySummary.module.scss';

/** The order the counts are shown in: the trip from start to finish, then cancelled. */
const STATUS_ORDER: BookingStatus[] = [
  'requested',
  'assigned',
  'en_route',
  'at_pickup',
  'to_hospital',
  'completed',
  'cancelled',
];

const AMBULANCE_TYPES: AmbulanceType[] = ['ALS', 'BLS'];

type Props = {
  date: string;
  /** Latest selectable date (today in IST): there is nothing to report for the future. */
  maxDate: string;
  onDateChange: (date: string) => void;
  summary: Summary | null;
  error: Error | null;
  /** Live fleet, for the "Fleet right now" panel (not tied to the selected date). */
  ambulances: Ambulance[] | null;
};

/** "71% of bookings created", or "" when there were no bookings (no dividing by zero). */
function shareOf(count: number, total: number): string {
  return total === 0 ? 'No bookings yet' : `${Math.round((count / total) * 100)}% of bookings created`;
}

/** The Summary page: the daily report for one date plus the live fleet. */
export function DailySummary({ date, maxDate, onDateChange, summary, error, ambulances }: Props) {
  // Only show data for the selected date, not the previous one while the new one loads.
  const current = summary?.date === date ? summary : null;
  const largestCount = current ? Math.max(1, ...Object.values(current.byStatus)) : 1;

  const fleet = ambulances ?? [];
  const free = fleet.filter((a) => a.status === 'available').length;

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <div>
          <h2 className={styles.title}>Daily summary</h2>
          <p className={styles.subtitle}>Bookings created on the selected day, in IST.</p>
        </div>
        <label className={styles.date}>
          <span>Date</span>
          <input
            type="date"
            value={date}
            max={maxDate}
            // Clearing the field gives "": keep the current date instead of asking the API for nothing.
            onChange={(event) => event.target.value && onDateChange(event.target.value)}
          />
        </label>
      </div>

      {error && !current && <p className={styles.message}>Could not load the summary: {error.message}</p>}
      {!error && !current && <p className={styles.message}>Loading…</p>}

      {current && (
        <>
          <div className={styles.stats}>
            <div className={styles.stat}>
              <span className={styles.label}>Bookings created</span>
              <span className={styles.value}>{current.totalBookings}</span>
              <span className={styles.hint}>All priorities</span>
            </div>
            <div className={styles.stat}>
              <span className={styles.label}>Avg time to pickup</span>
              <span className={styles.value}>
                {current.averageMinutesRequestedToPickup ?? '–'}
                {current.averageMinutesRequestedToPickup !== null && <small> min</small>}
              </span>
              <span className={styles.hint}>
                {current.pickupsMeasured === 0
                  ? 'No pickups yet'
                  : `Requested to at pickup, ${current.pickupsMeasured} ${current.pickupsMeasured === 1 ? 'booking' : 'bookings'}`}
              </span>
            </div>
            <div className={styles.stat}>
              <span className={styles.label}>Completed</span>
              <span className={styles.value}>{current.byStatus.completed}</span>
              <span className={styles.hint}>{shareOf(current.byStatus.completed, current.totalBookings)}</span>
            </div>
            <div className={styles.stat}>
              <span className={styles.label}>Cancelled</span>
              <span className={styles.value}>{current.byStatus.cancelled}</span>
              <span className={styles.hint}>{shareOf(current.byStatus.cancelled, current.totalBookings)}</span>
            </div>
          </div>

          <div className={styles.panels}>
            <section className={styles.panel} aria-labelledby="by-status-title">
              <h3 id="by-status-title">Bookings by status</h3>
              <ul className={styles.bars}>
                {STATUS_ORDER.map((status) => {
                  const count = current.byStatus[status];
                  return (
                    <li key={status} data-status={status}>
                      <span className={styles.dot} aria-hidden="true" />
                      <span className={styles.barLabel}>{STATUS_LABELS[status]}</span>
                      <span className={styles.track} aria-hidden="true">
                        {/* Bars are relative to the largest count; a 0 still shows a sliver of colour. */}
                        <span
                          className={styles.fill}
                          style={{ width: `${Math.max(3, (count / largestCount) * 100)}%` }}
                        />
                      </span>
                      <span className={styles.count}>{count}</span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className={styles.panel} aria-labelledby="fleet-now-title">
              <h3 id="fleet-now-title">Fleet right now</h3>
              <p className={styles.panelNote}>
                {ambulances ? `${free} of ${fleet.length} ambulances are free.` : 'Loading…'}
              </p>
              {fleet.length > 0 && (
                <div className={styles.split} aria-hidden="true">
                  <span className={styles.free} style={{ width: `${(free / fleet.length) * 100}%` }} />
                </div>
              )}
              <ul className={styles.types}>
                {AMBULANCE_TYPES.map((type) => {
                  const ofType = fleet.filter((a) => a.type === type);
                  const freeOfType = ofType.filter((a) => a.status === 'available').length;
                  return (
                    <li key={type}>
                      <span>{type}</span>
                      <span>
                        <strong>{freeOfType}</strong> free, {ofType.length - freeOfType} busy
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
