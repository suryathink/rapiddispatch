import { BOARD_COLUMNS, PRIORITY_RANK } from '@/lib/constants';
import type { Booking, BookingStatus, SmsNotification } from '@/types';

import styles from './Board.module.scss';
import { StatusColumn } from './StatusColumn';

type Props = {
  bookings: Booking[];
  latestSmsByBooking: Map<number, SmsNotification>;
  onChanged: () => void;
};

/** Critical first, then urgent, then normal; oldest first within a priority. */
function byUrgency(a: Booking, b: Booking): number {
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.createdAt.localeCompare(b.createdAt);
}

export function Board({ bookings, latestSmsByBooking, onChanged }: Props) {
  const byStatus = new Map<BookingStatus, Booking[]>(BOARD_COLUMNS.map((status) => [status, []]));
  for (const booking of bookings) {
    byStatus.get(booking.status)?.push(booking);
  }

  return (
    <div className={styles.board}>
      {BOARD_COLUMNS.map((status) => (
        <StatusColumn
          key={status}
          status={status}
          bookings={[...(byStatus.get(status) ?? [])].sort(byUrgency)}
          latestSmsByBooking={latestSmsByBooking}
          onChanged={onChanged}
        />
      ))}
    </div>
  );
}
