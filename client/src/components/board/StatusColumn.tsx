import { STATUS_LABELS } from '../../lib/constants';
import type { Booking, BookingStatus } from '../../types';
import { BookingCard } from './BookingCard';
import styles from './StatusColumn.module.scss';

type Props = {
  status: BookingStatus;
  bookings: Booking[];
  onChanged: () => void;
};

export function StatusColumn({ status, bookings, onChanged }: Props) {
  const criticalCount = bookings.filter((b) => b.priority === 'critical').length;

  return (
    <section className={styles.column} data-status={status} aria-labelledby={`column-${status}`}>
      <header className={styles.header}>
        <h2 id={`column-${status}`}>{STATUS_LABELS[status]}</h2>
        <span className={styles.count}>{bookings.length}</span>
        {criticalCount > 0 && <span className={styles.critical}>{criticalCount} critical</span>}
      </header>
      <div className={styles.cards}>
        {bookings.length === 0 ? (
          <p className={styles.empty}>No bookings</p>
        ) : (
          bookings.map((booking) => <BookingCard key={booking.id} booking={booking} onChanged={onChanged} />)
        )}
      </div>
    </section>
  );
}
