import type { ReactNode } from 'react';
import type { AmbulanceType, Priority } from '../../types';
import styles from './Badge.module.scss';

type BadgeProps = {
  tone: Priority | AmbulanceType | 'neutral';
  children: ReactNode;
};

/** Small pill label. The tone picks the colour (critical is red, ALS is purple, and so on). */
export function Badge({ tone, children }: BadgeProps) {
  return (
    <span className={styles.badge} data-tone={tone}>
      {children}
    </span>
  );
}
