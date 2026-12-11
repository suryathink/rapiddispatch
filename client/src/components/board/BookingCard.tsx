import { BookingActions } from '@/components/bookings/BookingActions';
import { Badge } from '@/components/ui/Badge';
import { PRIORITY_LABELS } from '@/lib/constants';
import { maskPhone, timeAgo } from '@/lib/format';
import type { Booking } from '@/types';

import styles from './BookingCard.module.scss';

type Props = {
  booking: Booking;
  onChanged: () => void;
};

export function BookingCard({ booking, onChanged }: Props) {
  return (
    <article
      className={styles.card}
      data-priority={booking.priority}
      aria-label={`${booking.patientName}, ${booking.priority}`}
    >
      <header className={styles.header}>
        <Badge tone={booking.priority}>{PRIORITY_LABELS[booking.priority]}</Badge>
        <time className={styles.time} dateTime={booking.createdAt} title={new Date(booking.createdAt).toLocaleString()}>
          {timeAgo(booking.createdAt)}
        </time>
      </header>

      <h3 className={styles.name}>{booking.patientName}</h3>
      <p className={styles.phone}>{maskPhone(booking.phone)}</p>

      <dl className={styles.details}>
        <div>
          <dt>To</dt>
          <dd>{booking.destinationHospital}</dd>
        </div>
        <div>
          <dt>Pickup</dt>
          <dd className={styles.coords}>
            {booking.pickup.lat.toFixed(4)}, {booking.pickup.lng.toFixed(4)}
          </dd>
        </div>
      </dl>

      {booking.ambulance && (
        <div className={styles.ambulance}>
          <span className={styles.vehicle}>{booking.ambulance.vehicleNumber}</span>
          <Badge tone={booking.ambulance.type}>{booking.ambulance.type}</Badge>
          {booking.etaMinutes !== null && booking.status === 'assigned' && (
            <span className={styles.eta}>ETA ~{booking.etaMinutes} min</span>
          )}
        </div>
      )}

      <BookingActions booking={booking} onChanged={onChanged} />
    </article>
  );
}
