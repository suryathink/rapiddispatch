import { Button } from '@/components/ui/Button';
import { useNow } from '@/hooks/useNow';
import { secondsAgo } from '@/lib/format';

import styles from './Header.module.scss';

export type View = 'board' | 'summary' | 'messages';

const TABS: { view: View; label: string }[] = [
  { view: 'board', label: 'Board' },
  { view: 'summary', label: 'Summary' },
  { view: 'messages', label: 'Messages' },
];

type Props = {
  view: View;
  onViewChange: (view: View) => void;
  onNewBooking: () => void;
  /** When the board data last arrived, for the live indicator. */
  lastUpdated: Date | null;
  connectionError: Error | null;
};

export function Header({ view, onViewChange, onNewBooking, lastUpdated, connectionError }: Props) {
  const now = useNow();

  let liveText = 'Connecting…';
  if (connectionError) liveText = 'Connection lost, retrying…';
  else if (lastUpdated) liveText = `Live, updated ${secondsAgo(lastUpdated, now)}`;

  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <span className={styles.logo} aria-hidden="true">
          +
        </span>
        <div>
          <h1>RapidDispatch</h1>
          <p>Hyderabad control</p>
        </div>
      </div>

      <nav className={styles.tabs} aria-label="Pages">
        {TABS.map((tab) => (
          <button
            key={tab.view}
            type="button"
            className={styles.tab}
            aria-current={view === tab.view ? 'page' : undefined}
            onClick={() => onViewChange(tab.view)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div className={styles.live} data-state={connectionError ? 'error' : 'ok'} role="status">
        <span className={styles.dot} aria-hidden="true" />
        <span className={styles.liveText}>{liveText}</span>
      </div>

      <Button variant="brand" onClick={onNewBooking}>
        + New booking
      </Button>
    </header>
  );
}
