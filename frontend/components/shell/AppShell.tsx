'use client';

import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { hydrateUi, useUi } from '@/lib/ui-store';
import { useSession } from '@/lib/session-store';
import { ErrorState, Skeleton } from '@/components/ui/States';
import { DemoLine } from './DemoLine';
import { RealtimeBridge } from './RealtimeBridge';
import { Sidebar } from './Sidebar';
import { usePhone } from './usePhone';
import { useShellMemory } from './useShellMemory';
import styles from './AppShell.module.css';
import { useT } from '@/components/i18n/LocaleProvider';

/** Authenticated frame: sidebar on the left, content on the right. Anonymous visitors go to sign-in. */
export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useT();
  const status = useSession((s) => s.status);
  const userId = useSession((s) => s.user?.id ?? null);
  const load = useSession((s) => s.load);
  const collapsed = useUi((s) => s.collapsed);
  const drawer = useUi((s) => s.drawer);
  const phone = usePhone();
  const router = useRouter();
  const pathname = usePathname();
  useShellMemory(userId, pathname);

  useEffect(() => {
    hydrateUi();
    if (useSession.getState().status === 'loading') void load();
  }, [load]);

  useEffect(() => {
    // Back to the same place afterwards, with its filters.
    if (status === 'anon') router.replace(useSession.getState().exit ?? `/sign-in?next=${encodeURIComponent(pathname + window.location.search)}`);
  }, [status, pathname, router]);

  if (status === 'loading') {
    return (
      <div className={styles.center} aria-busy="true">
        <div style={{ width: 'min(320px, 80vw)' }}>
          <Skeleton rows={3} label={t('shell.loading')} />
        </div>
      </div>
    );
  }
  if (status === 'offline') {
    return (
      <div className={styles.center}>
        <ErrorState title={t('shell.unreachableTitle')} message={t('shell.unreachable')} onRetry={() => void load()} center />
      </div>
    );
  }
  if (status !== 'authed') return null;

  return (
    <div className={styles.shell} data-collapsed={collapsed}>
      <Sidebar />
      {/* With the sheet open on a phone, what is behind it can't be reached. */}
      <main id="main" className={styles.main} tabIndex={-1} inert={phone && drawer}>
        <RealtimeBridge />
        <DemoLine />
        {children}
      </main>
    </div>
  );
}
