'use client';

import { useEffect } from 'react';
import { realtime } from '@/lib/realtime';

/**
 * Runs `again` whenever a personal list may be out of date: the page comes back into view, something in my updates
 * changes, or the connection returns. “My tasks” has no event of its own.
 */
export function useLive(again: () => void) {
  useEffect(() => {
    let wasAway = false;
    const visible = () => document.visibilityState === 'visible' && again();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', visible);
    const offs = [
      realtime.on('updates', () => again()),
      realtime.on('connected', (connected) => {
        if (!connected) wasAway = true;
        else if (wasAway) {
          wasAway = false;
          again();
        }
      }),
    ];
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
      offs.forEach((off) => off());
    };
  }, [again]);
}
