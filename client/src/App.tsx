import { useCallback, useMemo, useState } from 'react';

import styles from './App.module.scss';
import { BoardView } from './components/board/BoardView';
import { CreateBookingForm } from './components/bookings/CreateBookingForm';
import { Header, type View } from './components/layout/Header';
import { MessagesView } from './components/messages/MessagesView';
import { DailySummary } from './components/reports/DailySummary';
import { Modal } from './components/ui/Modal';
import { useAmbulances } from './hooks/useAmbulances';
import { useBookings } from './hooks/useBookings';
import { useDailySummary } from './hooks/useDailySummary';
import { useNotifications } from './hooks/useNotifications';
import { REPORT_TIMEZONE } from './lib/constants';
import { todayIn } from './lib/format';
import type { SmsNotification } from './types';

/** Three pages (Board, Summary and Messages) switched by the header tabs; no router needed for a single screen app. */
export default function App() {
  const [view, setView] = useState<View>('board');
  const [bookingFormOpen, setBookingFormOpen] = useState(false);

  const bookings = useBookings();
  const ambulances = useAmbulances();
  const today = todayIn(REPORT_TIMEZONE);
  const [summaryDate, setSummaryDate] = useState(today);
  const summary = useDailySummary(summaryDate);
  const notifications = useNotifications();

  // The newest SMS for each booking, for the line on its card. The feed is newest first.
  const latestSmsByBooking = useMemo(() => {
    const latest = new Map<number, SmsNotification>();
    for (const sms of notifications.data ?? []) {
      if (!latest.has(sms.bookingId)) latest.set(sms.bookingId, sms);
    }
    return latest;
  }, [notifications.data]);

  const { refetch: refetchBookings } = bookings;
  const { refetch: refetchAmbulances } = ambulances;
  const { refetch: refetchSummary } = summary;
  const { refetch: refetchNotifications } = notifications;

  // After any change, refresh everything right away instead of waiting for the next poll.
  const refreshAll = useCallback(() => {
    refetchBookings();
    refetchAmbulances();
    refetchSummary();
    refetchNotifications();
  }, [refetchBookings, refetchAmbulances, refetchSummary, refetchNotifications]);

  const closeBookingForm = useCallback(() => setBookingFormOpen(false), []);

  return (
    <div className={styles.app}>
      <Header
        view={view}
        onViewChange={setView}
        onNewBooking={() => setBookingFormOpen(true)}
        lastUpdated={bookings.lastUpdated}
        connectionError={bookings.error}
      />

      <main className={styles.main}>
        {view === 'board' ? (
          <BoardView
            bookings={bookings.data}
            bookingsLoading={bookings.isLoading}
            bookingsError={bookings.error}
            ambulances={ambulances.data}
            ambulancesError={ambulances.error}
            latestSmsByBooking={latestSmsByBooking}
            onChanged={refreshAll}
          />
        ) : view === 'summary' ? (
          <DailySummary
            date={summaryDate}
            maxDate={today}
            onDateChange={setSummaryDate}
            summary={summary.data}
            error={summary.error}
            ambulances={ambulances.data}
          />
        ) : (
          <MessagesView
            notifications={notifications.data}
            isLoading={notifications.isLoading}
            error={notifications.error}
          />
        )}
      </main>

      <Modal open={bookingFormOpen} title="New booking" onClose={closeBookingForm}>
        <CreateBookingForm
          onCreated={() => {
            refreshAll();
            closeBookingForm();
          }}
        />
      </Modal>
    </div>
  );
}
