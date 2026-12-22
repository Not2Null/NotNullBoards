import type { ReactNode } from 'react';
import { Button } from './Button';
import styles from './States.module.css';

export function Skeleton({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className={styles.skeleton} role="status" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={styles.bar} style={{ width: `${80 - i * 12}%` }} />
      ))}
      <span className="visually-hidden">{label}…</span>
    </div>
  );
}

export function SlipSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className={styles.skeleton} role="status" aria-label="Loading tasks">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={styles.slip} />
      ))}
      <span className="visually-hidden">Loading tasks…</span>
    </div>
  );
}

export function EmptyState({ title, children, action, center }: { title: string; children?: ReactNode; action?: ReactNode; center?: boolean }) {
  return (
    <section className={`${styles.empty} ${center ? styles.center : ''}`}>
      <h2 className={styles.title}>{title}</h2>
      {children ? <div className={styles.text}>{children}</div> : null}
      {action}
    </section>
  );
}

export function ErrorState({ message, onRetry, title = 'Something did not load', center }: { message: string; onRetry?: () => void; title?: string; center?: boolean }) {
  return (
    <section className={`${styles.error} ${center ? styles.center : ''}`} role="alert">
      <h2 className={`${styles.title} ${styles.errorTitle}`}>{title}</h2>
      <p className={styles.text}>{message}</p>
      {onRetry ? (
        <Button onClick={onRetry} variant="secondary">
          Try again
        </Button>
      ) : null}
    </section>
  );
}
