'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, describeError } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { todayKey } from '@/lib/filters';
import type { User } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { SampleBoard } from './SampleBoard';
import styles from './landing.module.css';
import { toast } from '@/lib/toast-store';

export function Landing() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const today = todayKey();

  async function tryDemo() {
    setBusy(true);
    try {
      const r = await api<{ user: User; workspaceId: string; boardId: string }>('/demo', { method: 'POST', body: {} });
      await useSession.getState().setSignedIn(r.user);
      router.push(`/w/${r.workspaceId}/b/${r.boardId}`);
    } catch (err) {
      toast(`The demo didn't open. ${describeError(err)}`, { tone: 'error' });
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <span className={styles.wordmark}>Tickln</span>
        <nav aria-label="Account" style={{ display: 'flex', gap: 8 }}>
          <Link href="/sign-in" style={{ alignSelf: 'center', fontSize: 'var(--fs-sm)', color: 'var(--ink-2)', textDecoration: 'none', padding: '0 8px', minHeight: 'var(--target)', display: 'inline-flex', alignItems: 'center' }}>
            Sign in
          </Link>
        </nav>
      </header>
      <main id="main" style={{ display: 'contents' }}>
        <section className={styles.hero} aria-labelledby="landing-h">
          <h1 id="landing-h" className={styles.headline}>
            A shared task board for small teams.
          </h1>
          <p className={styles.lede}>Tickln keeps lists, tasks and people on one board, and every change reaches the others on it as it happens.</p>
          <div className={styles.actions}>
            <Button variant="primary" busy={busy} onClick={tryDemo}>
              Try the demo
            </Button>
            <Button onClick={() => router.push('/sign-in')}>Sign in</Button>
            <Button variant="ghost" onClick={() => router.push('/register')}>
              Create an account
            </Button>
          </div>
          <p className={styles.note}>The demo opens a private sample workspace with made-up people. It is deleted after 24 hours. Your own boards are never touched.</p>
        </section>
        <section className={styles.sample} aria-label="Sample board">
          <div className={styles.sampleCap}>
            <span>Sample board, with made-up names</span>
            <span>Read only here. Open the demo to move things.</span>
          </div>
          <div className={styles.frame}>
            <SampleBoard today={today} />
          </div>
        </section>
        <section className={styles.facts} aria-label="What you get">
          <p className={styles.fact}>
            <strong>Live for everyone</strong>
            Changes appear on other screens at once. If the connection drops, the board says so and catches up when it returns.
          </p>
          <p className={styles.fact}>
            <strong>Undo that works</strong>
            Moves and archives can be undone. A change that the server refuses is put back, and you are told why.
          </p>
          <p className={styles.fact}>
            <strong>Keyboard and phone</strong>
            Pick up a task with Space and move it with the arrow keys. On a phone, lists swipe one at a time.
          </p>
        </section>
      </main>
    </div>
  );
}
