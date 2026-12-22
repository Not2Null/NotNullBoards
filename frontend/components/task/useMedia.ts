'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Whether a media query matches. False on the server. */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

export const PHONE = '(max-width: 719px)';
export const TOUCH = '(pointer: coarse)';
