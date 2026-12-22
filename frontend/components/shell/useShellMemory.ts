'use client';

import { useEffect } from 'react';
import { lastBoard } from '@/lib/remember';
import { useUnread, watchUnread } from '@/lib/updates-store';

/** What the app frame keeps current: the unread number, also in the page's title, and the board looked at last. */
export function useShellMemory(userId: string | null, pathname: string) {
  const unread = useUnread((s) => s.unread);

  useEffect(() => (userId ? watchUnread() : undefined), [userId]);

  useEffect(() => {
    const [, ws, board] = pathname.match(/^\/w\/([^/]+)\/b\/([^/]+)/) ?? [];
    if (userId && ws && board) lastBoard.set(userId, ws, board);
  }, [userId, pathname]);

  // Next writes the title again after every navigation, so the number is put back whenever the title changes.
  useEffect(() => {
    const bare = () => document.title.replace(/^\(\d+\+?\) /, '');
    const write = () => {
      const want = unread ? `(${unread > 99 ? '99+' : unread}) ${bare()}` : bare();
      if (document.title !== want) document.title = want;
    };
    write();
    const watcher = new MutationObserver(write);
    watcher.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      watcher.disconnect();
      document.title = bare();
    };
  }, [unread]);
}
