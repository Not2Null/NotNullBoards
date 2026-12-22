'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { realtime } from '@/lib/realtime';
import { useConnection } from '@/lib/connection-store';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { toast } from '@/lib/toast-store';
import { tr } from '@/lib/i18n/active';

/** Routes socket-level news (membership, connection) to the stores that show it. Mounted once, inside the app. */
export function RealtimeBridge() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // The browser's own signal comes first; the socket notices a dead network only after its ping times out.
    const onOffline = () => useConnection.getState().offline();
    const onOnline = () => realtime.reconnect();
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    const lost = (wsId: string, name: string | undefined) => {
      toast(name ? tr('shell.removedFrom', { name }) : tr('shell.removed'), { tone: 'error', ttlMs: 9000 });
      if (pathname.startsWith(`/w/${wsId}`)) router.replace('/account');
    };
    // Workspace news isn't numbered like board events, so after a pause everything about workspaces is read again.
    const afterPause = async () => {
      const { user, workspaces: before } = useSession.getState();
      await useSession.getState().refreshWorkspaces();
      const now = useSession.getState();
      if (!user || now.user?.id !== user.id) return;
      const mine = now.workspaces.map((w) => w.id);
      for (const w of before) if (!mine.includes(w.id)) lost(w.id, w.name);
      await useWorkspaces.getState().refreshAll(mine);
    };
    const offs = [
      realtime.on('connected', (c) => {
        const back = c && ['reconnecting', 'blocked'].includes(useConnection.getState().state);
        useConnection.getState().set(c);
        if (back) void afterPause();
      }),
      realtime.on('blocked', () => useConnection.getState().block()),
      realtime.on('workspace', (wsId) => {
        void useWorkspaces.getState().refresh(wsId);
        void useSession.getState().refreshWorkspaces();
      }),
      realtime.on('removed', (wsId) => {
        const name = useSession.getState().workspaces.find((w) => w.id === wsId)?.name;
        void useSession.getState().refreshWorkspaces();
        lost(wsId, name);
      }),
      realtime.on('unauthorized', () => {
        void useSession.getState().load();
      }),
    ];
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      offs.forEach((off) => off());
    };
    // pathname is read inside the handler; re-binding on every navigation is cheap and keeps it current
  }, [pathname, router]);

  return null;
}
