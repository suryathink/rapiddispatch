import { STATUS_LABELS } from '@/lib/constants';
import type { Booking, BookingStatus, SmsNotification } from '@/types';

import { BookingCard } from './BookingCard';
import styles from './StatusColumn.module.scss';

type Props = {
  status: BookingStatus;
  bookings: Booking[];
  latestSmsByBooking: Map<number, SmsNotification>;
  onChanged: () => void;
};

export function StatusColumn({ status, bookings, latestSmsByBooking, onChanged }: Props) {
  return (
    <section className={styles.column} data-status={status} aria-labelledby={`column-${status}`}>
      <header className={styles.header}>
        <span className={styles.dot} aria-hidden="true" />
        <h3 id={`column-${status}`}>{STATUS_LABELS[status]}</h3>
        <span className={styles.count}>{bookings.length}</span>
      </header>
      <div className={styles.cards}>
        {bookings.length === 0 ? (
          <p className={styles.empty}>No bookings</p>
        ) : (
          bookings.map((booking) => (
            <BookingCard
              key={booking.id}
              booking={booking}
              sms={latestSmsByBooking.get(booking.id)}
              onChanged={onChanged}
            />
          ))
        )}
      </div>
    </section>
  );
}
