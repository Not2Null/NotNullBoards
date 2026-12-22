'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { hydrateUi, useUi } from '@/lib/ui-store';
import { useSession } from '@/lib/session-store';
import { ErrorState, Skeleton } from '@/components/ui/States';
import { RealtimeBridge } from './RealtimeBridge';
import { Sidebar } from './Sidebar';
import styles from './AppShell.module.css';

/** Authenticated frame: sidebar on the left, content on the right. Anonymous visitors go to sign-in. */
export function AppShell({ children }: { children: ReactNode }) {
  const status = useSession((s) => s.status);
  const load = useSession((s) => s.load);
  const collapsed = useUi((s) => s.collapsed);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    hydrateUi();
    if (useSession.getState().status === 'loading') void load();
  }, [load]);

  useEffect(() => {
    if (status === 'anon') router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
  }, [status, pathname, router]);

  if (status === 'loading') {
    return (
      <div className={styles.center} aria-busy="true">
        <div style={{ width: 'min(320px, 80vw)' }}>
          <Skeleton rows={3} label="Loading your workspace" />
        </div>
      </div>
    );
  }
  if (status === 'offline') {
    return (
      <div className={styles.center}>
        <ErrorState title="The server can't be reached" message="Check your connection. Tickln keeps trying and opens by itself as soon as the server answers." onRetry={() => void load()} center />
      </div>
    );
  }
  if (status !== 'authed') return null;

  return (
    <div className={styles.shell} data-collapsed={collapsed}>
      <Sidebar />
      <main id="main" className={styles.main} tabIndex={-1}>
        <RealtimeBridge />
        {children}
      </main>
    </div>
  );
}
