import { useCallback } from 'react';

import styles from './App.module.scss';
import { AmbulanceList } from './components/ambulances/AmbulanceList';
import { Board } from './components/board/Board';
import { CreateBookingForm } from './components/bookings/CreateBookingForm';
import { Header } from './components/layout/Header';
import { useAmbulances } from './hooks/useAmbulances';
import { useBookings } from './hooks/useBookings';

export default function App() {
  const bookings = useBookings();
  const ambulances = useAmbulances();
  const { refetch: refetchBookings } = bookings;
  const { refetch: refetchAmbulances } = ambulances;

  // After any change, refresh both right away instead of waiting for the next poll.
  const refreshAll = useCallback(() => {
    refetchBookings();
    refetchAmbulances();
  }, [refetchBookings, refetchAmbulances]);

  const activeBookings = bookings.data ?? [];
  const criticalWaiting = activeBookings.filter((b) => b.priority === 'critical' && b.status === 'requested').length;

  return (
    <div className={styles.app}>
      <Header
        activeCount={activeBookings.length}
        criticalWaiting={criticalWaiting}
        lastUpdated={bookings.lastUpdated}
        connectionError={bookings.error}
      />

      <main className={styles.main}>
        <section className={styles.boardArea} aria-label="Active bookings">
          {bookings.isLoading ? (
            <p className={styles.status}>Loading bookings…</p>
          ) : bookings.error && !bookings.data ? (
            <p className={styles.status} role="alert">
              Could not load bookings: {bookings.error.message}
            </p>
          ) : (
            <Board bookings={activeBookings} onChanged={refreshAll} />
          )}
        </section>

        <aside className={styles.sidebar}>
          <CreateBookingForm onCreated={refreshAll} />
          <AmbulanceList ambulances={ambulances.data} bookings={activeBookings} error={ambulances.error} />
        </aside>
      </main>
    </div>
  );
}
