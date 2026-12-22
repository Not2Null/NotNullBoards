'use client';

import type { ReactNode } from 'react';
import { Button } from './Button';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './States.module.css';

export function Skeleton({ rows = 3, label: given }: { rows?: number; label?: string }) {
  const { t } = useT();
  const label = given ?? t('common.loading');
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
  const { t } = useT();
  return (
    <div className={styles.skeleton} role="status" aria-label={t('common.loadingTasks')}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={styles.slip} />
      ))}
      <span className="visually-hidden">{t('common.loadingTasks')}…</span>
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

export function ErrorState({ message, onRetry, title, center }: { message: string; onRetry?: () => void; title?: string; center?: boolean }) {
  const { t } = useT();
  return (
    <section className={`${styles.error} ${center ? styles.center : ''}`} role="alert">
      <h2 className={`${styles.title} ${styles.errorTitle}`}>{title ?? t('common.didNotLoad')}</h2>
      <p className={styles.text}>{message}</p>
      {onRetry ? (
        <Button onClick={onRetry} variant="secondary">
          {t('common.tryAgain')}
        </Button>
      ) : null}
    </section>
  );
}
