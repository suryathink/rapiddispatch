import { BookingActions } from '@/components/bookings/BookingActions';
import { Badge } from '@/components/ui/Badge';
import { PRIORITY_LABELS } from '@/lib/constants';
import { nearestArea, timeAgo } from '@/lib/format';
import type { Booking, SmsNotification } from '@/types';

import styles from './BookingCard.module.scss';

type Props = {
  booking: Booking;
  /** The newest SMS to this patient, if any (one is sent when an ambulance is assigned). */
  sms?: SmsNotification;
  onChanged: () => void;
};

/** The line under the ambulance: ETA while it is on its way, then where the trip is at. */
function tripNote(booking: Booking): string | null {
  if ((booking.status === 'assigned' || booking.status === 'en_route') && booking.etaMinutes !== null) {
    return `ETA ${booking.etaMinutes} min`;
  }
  if (booking.status === 'at_pickup') return 'On scene';
  if (booking.status === 'to_hospital') return 'Patient on board';
  return null;
}

/** "SMS sent to patient 12s ago", or where it is while still on its way. */
function smsLine(sms: SmsNotification): string {
  if (sms.state === 'sent') return `SMS sent to patient ${timeAgo(sms.sentAt!)}`;
  if (sms.state === 'failed') return 'SMS to patient failed';
  return 'SMS to patient on its way…';
}

export function BookingCard({ booking, sms, onChanged }: Props) {
  const { lat, lng } = booking.pickup;
  const note = tripNote(booking);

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

      <div>
        <h4 className={styles.name}>{booking.patientName}</h4>
        {/* Not masked: this is an assignment with made-up data. A real production system would mask the phone (e.g. 98XXXXXX10),
            because the board is shown on a shared screen. */}
        <p className={styles.phone}>{booking.phone}</p>
      </div>

      <dl className={styles.route}>
        <div>
          <dt>From</dt>
          <dd title={`${lat.toFixed(4)}, ${lng.toFixed(4)}`}>{nearestArea(lat, lng)}</dd>
        </div>
        <div>
          <dt>To</dt>
          <dd>{booking.destinationHospital}</dd>
        </div>
      </dl>

      {booking.ambulance ? (
        <div className={styles.ambulance}>
          <span className={styles.vehicle}>{booking.ambulance.vehicleNumber}</span>
          <Badge tone={booking.ambulance.type}>{booking.ambulance.type}</Badge>
          {note && <span className={styles.note}>{note}</span>}
        </div>
      ) : (
        booking.status === 'requested' && <p className={styles.waiting}>Waiting for an ambulance</p>
      )}

      {sms && (
        <p className={styles.sms} data-state={sms.state}>
          <span className={styles.smsDot} aria-hidden="true" />
          {smsLine(sms)}
        </p>
      )}

      <BookingActions booking={booking} onChanged={onChanged} />
    </article>
  );
}
