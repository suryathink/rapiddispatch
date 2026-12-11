import { useState } from 'react';

import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/toastContext';
import { ApiError, api } from '@/lib/api';
import { ACTION_LABELS } from '@/lib/constants';
import type { Booking, BookingStatus } from '@/types';

import styles from './BookingActions.module.scss';

type Props = {
  booking: Booking;
  /** Called after every request, success or failure, so the board refetches right away. */
  onChanged: () => void;
};

type PendingAction = 'assign' | BookingStatus | null;

/**
 * The buttons on a booking card. Which buttons appear comes entirely from the API:
 * "Assign ambulance" for a requested booking, plus one button per allowedTransitions entry.
 * There are no status rules in the frontend.
 */
export function BookingActions({ booking, onChanged }: Props) {
  const { notify } = useToast();
  const [pending, setPending] = useState<PendingAction>(null);

  async function perform(
    action: PendingAction,
    request: () => Promise<Booking>,
    successMessage: (b: Booking) => string,
  ) {
    setPending(action);
    try {
      const updated = await request();
      notify('success', successMessage(updated));
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setPending(null);
      // Refetch on failure too: a 409 usually means someone else changed this booking.
      onChanged();
    }
  }

  function assign() {
    void perform(
      'assign',
      () => api.assignAmbulance(booking.id),
      (b) =>
        `${b.ambulance?.vehicleNumber} (${b.ambulance?.type}) assigned to ${b.patientName}. ETA ~${b.etaMinutes} min.`,
    );
  }

  function moveTo(status: BookingStatus) {
    if (status === 'cancelled' && !window.confirm(`Cancel the booking for ${booking.patientName}?`)) {
      return;
    }
    void perform(
      status,
      () => api.updateStatus(booking.id, status),
      (b) => `${b.patientName}: ${ACTION_LABELS[status].toLowerCase()} ✓`,
    );
  }

  const busy = pending !== null;
  const forward = booking.allowedTransitions.filter((s) => s !== 'cancelled');
  const canCancel = booking.allowedTransitions.includes('cancelled');

  return (
    <div className={styles.actions}>
      {booking.status === 'requested' && (
        <Button variant="primary" size="sm" onClick={assign} loading={pending === 'assign'} disabled={busy}>
          {ACTION_LABELS.assigned}
        </Button>
      )}
      {forward.map((status) => (
        <Button
          key={status}
          variant="primary"
          size="sm"
          onClick={() => moveTo(status)}
          loading={pending === status}
          disabled={busy}
        >
          {ACTION_LABELS[status]}
        </Button>
      ))}
      {canCancel && (
        <Button
          variant="ghost"
          size="sm"
          className={styles.cancel}
          onClick={() => moveTo('cancelled')}
          loading={pending === 'cancelled'}
          disabled={busy}
        >
          {ACTION_LABELS.cancelled}
        </Button>
      )}
    </div>
  );
}
