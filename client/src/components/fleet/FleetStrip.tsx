import type { Ambulance, Booking } from '@/types';

import styles from './FleetStrip.module.scss';

type Props = {
  ambulances: Ambulance[] | null;
  /** Used to name the patient a busy ambulance is serving, in the chip's tooltip. */
  bookings: Booking[];
  error: Error | null;
};

/** One chip per ambulance: green dot when free, grey when busy. Sorted by vehicle number so chips don't jump around. */
export function FleetStrip({ ambulances, bookings, error }: Props) {
  const patientByBooking = new Map(bookings.map((b) => [b.id, b.patientName]));
  const sorted = [...(ambulances ?? [])].sort((a, b) => a.vehicleNumber.localeCompare(b.vehicleNumber));
  const available = sorted.filter((a) => a.status === 'available').length;

  function tooltip(ambulance: Ambulance): string {
    if (ambulance.status === 'available') return `${ambulance.vehicleNumber} (${ambulance.type}): available`;
    const patient = ambulance.activeBookingId ? patientByBooking.get(ambulance.activeBookingId) : undefined;
    return `${ambulance.vehicleNumber} (${ambulance.type}): busy${patient ? ` with ${patient}` : ''}`;
  }

  return (
    <section className={styles.fleet} aria-labelledby="fleet-title">
      <header className={styles.header}>
        <h2 id="fleet-title">Fleet</h2>
        {ambulances && (
          <span className={styles.counts}>
            {available} available, {sorted.length - available} busy
          </span>
        )}
        {!ambulances && <span className={styles.counts}>{error ? 'Could not load ambulances' : 'Loading…'}</span>}
      </header>

      <ul className={styles.chips}>
        {sorted.map((ambulance) => (
          <li key={ambulance.id} className={styles.chip} data-status={ambulance.status} title={tooltip(ambulance)}>
            <span className={styles.dot} aria-hidden="true" />
            <span className={styles.vehicle}>{ambulance.vehicleNumber}</span>
            <span className={styles.type}>{ambulance.type}</span>
            <span className="visually-hidden">{ambulance.status}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
