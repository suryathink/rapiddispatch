import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';

import styles from './Toast.module.scss';
import { ToastContext, type ToastKind } from './toastContext';

type Toast = { id: number; kind: ToastKind; message: string };

// Errors stay a little longer: the dispatcher needs time to read why something failed.
const DURATION_MS: Record<ToastKind, number> = { success: 4000, info: 4000, error: 7000 };

/** A minimal toast system: notify() adds a message that disappears on its own or on click. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (kind: ToastKind, message: string) => {
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-4), { id, kind, message }]); // keep at most 5
      window.setTimeout(() => dismiss(id), DURATION_MS[kind]);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={styles.region} aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <button
            key={toast.id}
            type="button"
            className={styles.toast}
            data-kind={toast.kind}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            onClick={() => dismiss(toast.id)}
            title="Dismiss"
          >
            <span className={styles.icon} aria-hidden="true">
              {toast.kind === 'success' ? '✓' : toast.kind === 'error' ? '!' : 'i'}
            </span>
            <span>{toast.message}</span>
          </button>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
