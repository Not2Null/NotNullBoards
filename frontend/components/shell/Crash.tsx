'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/Button';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './crash.module.css';

/** What is shown when a page fails to draw: say so, offer the same page again and a way out. */
export function Crash({ error, retry }: { error: Error; retry: () => void }) {
  const { t } = useT();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className={styles.wrap} role="alert">
      <div className={styles.sheet}>
        <h1 className={styles.title}>{t('crash.title')}</h1>
        <p className={styles.body}>{t('crash.body')}</p>
        <div className={styles.actions}>
          <Button variant="primary" onClick={retry}>
            {t('common.tryAgain')}
          </Button>
          <Link href="/start" className={styles.link}>
            {t('crash.home')}
          </Link>
        </div>
      </div>
    </div>
  );
}
