'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { demoEnds, onRemembered, rememberedVersion } from '@/lib/remember';
import { useSession } from '@/lib/session-store';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './DemoLine.module.css';

/** For somebody trying the demo: when it goes, and how to keep their own work. */
export function DemoLine() {
  const { t, time } = useT();
  const user = useSession((s) => s.user);
  useSyncExternalStore(onRemembered, rememberedVersion, () => 0);
  if (!user?.demo) return null;
  const ends = demoEnds.get(user.id);
  const today = ends !== null && new Date(ends).toDateString() === new Date().toDateString();
  return (
    <aside className={styles.line} aria-label={t('demo.label')}>
      <span className={styles.name}>{t('demo.label')}</span>
      <span>{ends === null ? t('demo.ends') : t(today ? 'demo.endsToday' : 'demo.endsTomorrow', { time: time(ends) })}</span>
      <Link href="/register" className={styles.link}>
        {t('demo.account')}
      </Link>
    </aside>
  );
}
