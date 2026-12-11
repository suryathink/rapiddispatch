import { Badge } from '@/components/ui/Badge';
import type { Ambulance, Booking } from '@/types';

import styles from './AmbulanceList.module.scss';

type Props = {
  ambulances: Ambulance[] | null;
  /** Used to show which patient a busy ambulance is serving. */
  bookings: Booking[];
  error: Error | null;
};

export function AmbulanceList({ ambulances, bookings, error }: Props) {
  const patientByBooking = new Map(bookings.map((b) => [b.id, b.patientName]));
  const available = ambulances?.filter((a) => a.status === 'available').length ?? 0;
  const busy = (ambulances?.length ?? 0) - available;

  // Available first so the dispatcher sees free capacity at a glance.
  const sorted = [...(ambulances ?? [])].sort(
    (a, b) =>
      Number(a.status === 'busy') - Number(b.status === 'busy') || a.vehicleNumber.localeCompare(b.vehicleNumber),
  );

  return (
    <section className={styles.panel} aria-labelledby="ambulances-title">
      <header className={styles.header}>
        <h2 id="ambulances-title">Ambulances</h2>
        <div className={styles.counts}>
          <span data-status="available">{available} available</span>
          <span data-status="busy">{busy} busy</span>
        </div>
      </header>

      {error && !ambulances && <p className={styles.message}>Could not load ambulances.</p>}
      {!error && !ambulances && <p className={styles.message}>Loading…</p>}

      <ul className={styles.list}>
        {sorted.map((ambulance) => (
          <li key={ambulance.id} className={styles.item} data-status={ambulance.status}>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.vehicle}>{ambulance.vehicleNumber}</span>
            <Badge tone={ambulance.type}>{ambulance.type}</Badge>
            <span className={styles.state}>
              {ambulance.status === 'available'
                ? 'Available'
                : (ambulance.activeBookingId && patientByBooking.get(ambulance.activeBookingId)) || 'Busy'}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
