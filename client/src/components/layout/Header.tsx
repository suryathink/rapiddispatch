import styles from './Header.module.scss';

type Props = {
  activeCount: number;
  criticalWaiting: number;
  lastUpdated: Date | null;
  connectionError: Error | null;
};

export function Header({ activeCount, criticalWaiting, lastUpdated, connectionError }: Props) {
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <span className={styles.logo} aria-hidden="true">
          +
        </span>
        <div>
          <h1>RapidDispatch</h1>
          <p>Hyderabad dispatch board</p>
        </div>
      </div>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <strong>{activeCount}</strong>
          <span>active</span>
        </div>
        <div className={styles.stat} data-alert={criticalWaiting > 0 || undefined}>
          <strong>{criticalWaiting}</strong>
          <span>critical waiting</span>
        </div>
      </div>

      <div className={styles.live} data-state={connectionError ? 'error' : 'ok'} role="status">
        <span className={styles.pulse} aria-hidden="true" />
        {connectionError
          ? 'Connection lost, retrying…'
          : lastUpdated
            ? `Live · updated ${lastUpdated.toLocaleTimeString()}`
            : 'Connecting…'}
      </div>
    </header>
  );
}
