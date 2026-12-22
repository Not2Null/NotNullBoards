'use client';

import Link from 'next/link';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from '@/components/shell/crash.module.css';

export default function NotFound() {
  const { t, rich } = useT();
  return (
    <main id="main" className={styles.wrap}>
      <div className={styles.sheet}>
        <h1 className={styles.title}>{t('notFound.title')}</h1>
        <p className={styles.body}>
          {rich('notFound.body', {
            link: (
              <Link href="/" style={{ textDecoration: 'underline' }}>
                {t('notFound.link')}
              </Link>
            ),
          })}
        </p>
      </div>
    </main>
  );
}
