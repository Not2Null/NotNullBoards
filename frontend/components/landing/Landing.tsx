'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { api, describeError } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { todayKey } from '@/lib/filters';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { SampleBoard } from './SampleBoard';
import styles from './landing.module.css';
import { toast } from '@/lib/toast-store';
import { useT } from '@/components/i18n/LocaleProvider';
import { LanguageSwitch } from '@/components/i18n/LanguageSwitch';

const noNews = () => () => {};

/** Today where the reader is. The server can't know it, so its page is drawn with the day in Universal Time first. */
function useToday(): string {
  return useSyncExternalStore(noNews, () => todayKey(), () => new Date().toISOString().slice(0, 10));
}

export function Landing() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const today = useToday();
  const { t } = useT();

  async function tryDemo() {
    setBusy(true);
    try {
      const r = await api<{ user: User; workspaceId: string; boardId: string }>('/demo', { method: 'POST', body: {} });
      await useSession.getState().setSignedIn(r.user);
      router.push(`/w/${r.workspaceId}/b/${r.boardId}`);
    } catch (err) {
      toast(t('landing.demoFailed', { reason: describeError(err) }), { tone: 'error' });
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <span className={styles.wordmark}>Tickln</span>
        <nav aria-label={t('landing.accountNav')} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <LanguageSwitch />
          <Link href="/sign-in" style={{ alignSelf: 'center', fontSize: 'var(--fs-sm)', color: 'var(--ink-2)', textDecoration: 'none', padding: '0 8px', minHeight: 'var(--target)', display: 'inline-flex', alignItems: 'center' }}>
            {t('auth.signIn')}
          </Link>
        </nav>
      </header>
      <main id="main" style={{ display: 'contents' }}>
        <section className={styles.hero} aria-labelledby="landing-h">
          <h1 id="landing-h" className={styles.headline}>
            {t('landing.headline')}
          </h1>
          <p className={styles.lede}>{t('landing.lede')}</p>
          <div className={styles.actions}>
            <Button variant="primary" busy={busy} onClick={tryDemo}>
              {t('landing.tryDemo')}
            </Button>
            <Button onClick={() => router.push('/sign-in')}>{t('auth.signIn')}</Button>
            <Button variant="ghost" onClick={() => router.push('/register')}>
              {t('auth.createAnAccount')}
            </Button>
          </div>
          <p className={styles.note}>{t('landing.note')}</p>
        </section>
        <section className={styles.sample} aria-label={t('landing.sampleLabel')}>
          <div className={styles.sampleCap}>
            <span>{t('landing.sampleCaption')}</span>
            <span>{t('landing.sampleHint')}</span>
          </div>
          <div className={styles.frame}>
            <SampleBoard today={today} />
          </div>
        </section>
        <section className={styles.facts} aria-label={t('landing.facts')}>
          <p className={styles.fact}>
            <strong>{t('landing.liveTitle')}</strong>
            {t('landing.liveBody')}
          </p>
          <p className={styles.fact}>
            <strong>{t('landing.undoTitle')}</strong>
            {t('landing.undoBody')}
          </p>
          <p className={styles.fact}>
            <strong>{t('landing.keysTitle')}</strong>
            {t('landing.keysBody')}
          </p>
        </section>
      </main>
    </div>
  );
}
