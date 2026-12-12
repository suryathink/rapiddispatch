import { type ReactNode, useEffect, useRef } from 'react';

import styles from './Modal.module.scss';

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

/**
 * A pop-up built on the native <dialog> element, which already traps focus, closes on Escape and
 * dims the page. Clicking the dimmed area outside the box also closes it.
 * Children are only rendered while open, so a form inside starts empty every time.
 */
export function Modal({ open, title, onClose, children }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="modal-title"
      onClose={onClose}
      // The inner box fills the dialog, so a click whose target is the dialog itself was on the backdrop.
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className={styles.box}>
        <header className={styles.header}>
          <h2 id="modal-title">{title}</h2>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        {open && children}
      </div>
    </dialog>
  );
}
