'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { realtime } from '@/lib/realtime';
import { useConnection } from '@/lib/connection-store';
import { useSession } from '@/lib/session-store';
import { useWorkspaces } from '@/lib/workspace-store';
import { toast } from '@/lib/toast-store';

/** Routes socket-level news (membership, connection) to the stores that show it. Mounted once, inside the app. */
export function RealtimeBridge() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const offs = [
      realtime.on('connected', (c) => useConnection.getState().set(c)),
      realtime.on('workspace', (wsId) => {
        void useWorkspaces.getState().refresh(wsId);
        void useSession.getState().refreshWorkspaces();
      }),
      realtime.on('removed', (wsId) => {
        const name = useSession.getState().workspaces.find((w) => w.id === wsId)?.name;
        void useSession.getState().refreshWorkspaces();
        toast(name ? `You were removed from “${name}”.` : 'You were removed from a workspace.', { tone: 'error', ttlMs: 9000 });
        if (pathname.startsWith(`/w/${wsId}`)) router.replace('/account');
      }),
      realtime.on('unauthorized', () => {
        void useSession.getState().load();
      }),
    ];
    return () => offs.forEach((off) => off());
    // pathname is read inside the handler; re-binding on every navigation is cheap and keeps it current
  }, [pathname, router]);

  return null;
}
