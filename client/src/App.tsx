import { useCallback, useState } from 'react';

import styles from './App.module.scss';
import { BoardView } from './components/board/BoardView';
import { CreateBookingForm } from './components/bookings/CreateBookingForm';
import { Header, type View } from './components/layout/Header';
import { DailySummary } from './components/reports/DailySummary';
import { Modal } from './components/ui/Modal';
import { useAmbulances } from './hooks/useAmbulances';
import { useBookings } from './hooks/useBookings';
import { useDailySummary } from './hooks/useDailySummary';
import { REPORT_TIMEZONE } from './lib/constants';
import { todayIn } from './lib/format';

/** Two pages (Board and Summary) switched by the header tabs; no router needed for a single screen app. */
export default function App() {
  const [view, setView] = useState<View>('board');
  const [bookingFormOpen, setBookingFormOpen] = useState(false);

  const bookings = useBookings();
  const ambulances = useAmbulances();
  const today = todayIn(REPORT_TIMEZONE);
  const [summaryDate, setSummaryDate] = useState(today);
  const summary = useDailySummary(summaryDate);

  const { refetch: refetchBookings } = bookings;
  const { refetch: refetchAmbulances } = ambulances;
  const { refetch: refetchSummary } = summary;

  // After any change, refresh everything right away instead of waiting for the next poll.
  const refreshAll = useCallback(() => {
    refetchBookings();
    refetchAmbulances();
    refetchSummary();
  }, [refetchBookings, refetchAmbulances, refetchSummary]);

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
            onChanged={refreshAll}
          />
        ) : (
          <DailySummary
            date={summaryDate}
            maxDate={today}
            onDateChange={setSummaryDate}
            summary={summary.data}
            error={summary.error}
            ambulances={ambulances.data}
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
