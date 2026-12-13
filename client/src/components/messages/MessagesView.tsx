import { useNow } from '@/hooks/useNow';
import { SMS_STATE_LABELS, SMS_TYPE_LABELS } from '@/lib/constants';
import { secondsAgo, timeAgo } from '@/lib/format';
import type { SmsNotification } from '@/types';

import styles from './MessagesView.module.scss';

type Props = {
  notifications: SmsNotification[] | null;
  isLoading: boolean;
  error: Error | null;
};

/** Seconds for fresh messages ("12s ago"), minutes and hours after that ("2 h 5 min ago"). */
function relativeTime(iso: string, now: number): string {
  const date = new Date(iso);
  return now - date.getTime() < 60_000 ? secondsAgo(date, now) : timeAgo(iso, now);
}

/** The line under each message: where it is on its way, or when and how it was sent. */
function deliveryNote(sms: SmsNotification): string {
  switch (sms.state) {
    case 'in_outbox':
      return sms.attempts > 0
        ? `SQS unreachable, retrying (attempt ${sms.attempts}). The worker sends it directly after 30s.`
        : 'Saved in the outbox with the booking change. The relay publishes it to SQS next.';
    case 'on_queue':
      return 'Published to SQS. Waiting for the worker to send it.';
    case 'failed':
      return 'Not sent: the worker gave up after 24 hours of failures.';
    case 'sent': {
      const at = new Date(sms.sentAt!).toLocaleTimeString();
      const after = sms.deliverySeconds !== null ? ` · ${sms.deliverySeconds}s after the booking change` : '';
      const via = sms.via === 'direct' ? ' · sent directly by the worker (SQS was down)' : ' · via SQS';
      return `Sent at ${at}${after}${via}`;
    }
  }
}

/** The Messages page: every patient SMS, live, from the outbox to sent. */
export function MessagesView({ notifications, isLoading, error }: Props) {
  const now = useNow();
  const list = notifications ?? [];

  const sent = list.filter((sms) => sms.state === 'sent');
  const onTheWay = list.filter((sms) => sms.state === 'in_outbox' || sms.state === 'on_queue').length;
  const direct = sent.filter((sms) => sms.via === 'direct').length;
  const timed = sent.filter((sms) => sms.deliverySeconds !== null);
  const averageSeconds =
    timed.length > 0 ? timed.reduce((total, sms) => total + sms.deliverySeconds!, 0) / timed.length : null;

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h2 className={styles.title}>Patient SMS</h2>
        <p className={styles.subtitle}>
          Messages the worker sends when an ambulance is assigned and when a trip is completed, updated live. Each one
          is saved in the outbox with the booking change, published to SQS, then sent by the worker.
        </p>
      </div>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.label}>Sent</span>
          <span className={styles.value}>{sent.length}</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.label}>On the way</span>
          <span className={styles.value}>{onTheWay}</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.label}>Avg delivery</span>
          <span className={styles.value}>
            {averageSeconds === null ? '–' : averageSeconds.toFixed(1)}
            {averageSeconds !== null && <small> s</small>}
          </span>
        </div>
        <div className={styles.stat}>
          <span className={styles.label}>Sent directly</span>
          <span className={styles.value}>{direct}</span>
        </div>
      </div>
      {list.length > 0 && <p className={styles.scope}>Counts cover the latest {list.length} messages.</p>}

      {isLoading ? (
        <p className={styles.message}>Loading…</p>
      ) : error && !notifications ? (
        <p className={styles.message} role="alert">
          Could not load messages: {error.message}
        </p>
      ) : list.length === 0 ? (
        <p className={styles.message}>
          No messages yet. Assign an ambulance to a booking and its SMS appears here within seconds.
        </p>
      ) : (
        <ol className={styles.list}>
          {list.map((sms) => (
            <li key={sms.eventId} className={styles.item} data-state={sms.state}>
              <div className={styles.top}>
                <span className={styles.state}>
                  <span className={styles.dot} aria-hidden="true" />
                  {SMS_STATE_LABELS[sms.state]}
                </span>
                <span className={styles.to}>
                  To <strong>{sms.patientName}</strong> · {sms.to}
                </span>
                <span className={styles.type}>{SMS_TYPE_LABELS[sms.type]}</span>
                <span className={styles.booking}>Booking #{sms.bookingId}</span>
                <time
                  className={styles.time}
                  dateTime={sms.sentAt ?? sms.createdAt}
                  title={new Date(sms.sentAt ?? sms.createdAt).toLocaleString()}
                >
                  {relativeTime(sms.sentAt ?? sms.createdAt, now)}
                </time>
              </div>
              <p className={styles.bubble}>{sms.message}</p>
              <p className={styles.note}>{deliveryNote(sms)}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
