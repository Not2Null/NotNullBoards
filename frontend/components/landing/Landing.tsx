'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, describeError } from '@/lib/api';
import { demoEnds } from '@/lib/remember';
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
const DAY_MS = 86_400_000;

/** Today where the reader is. The server can't know it, so its page is drawn with the day in Universal Time first. */
function useToday(): string {
  return useSyncExternalStore(noNews, () => todayKey(), () => new Date().toISOString().slice(0, 10));
}

/** Whether somebody who comes back is still signed in, so that the way on is one press away. */
function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let alive = true;
    api('/me').then(
      () => alive && setSignedIn(true),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  return signedIn;
}

export function Landing() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const today = useToday();
  const signedIn = useSignedIn();
  const { t, number } = useT();

  async function tryDemo() {
    setBusy(true);
    try {
      const r = await api<{ user: User; workspaceId: string; boardId: string }>('/demo', { method: 'POST', body: {} });
      // The server doesn't say when a demo ends; it is a day from now.
      demoEnds.set(r.user.id, Date.now() + DAY_MS);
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
        <nav aria-label={t('landing.accountNav')} className={styles.nav}>
          <LanguageSwitch />
          <Link href={signedIn ? '/start' : '/sign-in'} className={styles.navLink}>
            {t(signedIn ? 'landing.boards' : 'auth.signIn')}
          </Link>
        </nav>
      </header>
      <main id="main">
        <section className={styles.hero} aria-labelledby="landing-h">
          <h1 id="landing-h" className={styles.headline}>
            {t('landing.headline')}
          </h1>
          <div className={styles.pitch}>
            <p className={styles.lede}>{t('landing.lede')}</p>
            <div className={styles.actions}>
              <Button variant="primary" className={styles.main} onClick={() => router.push(signedIn ? '/start' : '/register')}>
                {t(signedIn ? 'landing.boards' : 'landing.create')}
              </Button>
              <Button className={styles.second} busy={busy} onClick={() => void tryDemo()}>
                {t('landing.tryDemo')}
              </Button>
            </div>
            <p className={styles.note}>{t('landing.note')}</p>
          </div>
        </section>

        <section className={styles.sample} aria-label={t('landing.sampleSection')}>
          <SampleBoard today={today} />
        </section>

        <section className={styles.steps} aria-labelledby="steps-h">
          <h2 id="steps-h" className={styles.stepsTitle}>
            {t('landing.stepsTitle')}
          </h2>
          <ol>
            {([1, 2, 3] as const).map((i) => (
              <li key={i}>
                <span className={styles.stepNumber} aria-hidden="true">
                  {number(i)}
                </span>
                <h3>{t(`landing.step${i}Title`)}</h3>
                <p>{t(`landing.step${i}Body`)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.facts} aria-label={t('landing.facts')}>
          <dl>
            {(['live', 'undo', 'keys'] as const).map((key) => (
              <div key={key}>
                <dt>{t(`landing.${key}Title`)}</dt>
                <dd>{t(`landing.${key}Body`)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
    </div>
  );
}
