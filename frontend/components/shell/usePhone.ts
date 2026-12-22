'use client';

import { useSyncExternalStore } from 'react';

const PHONE = '(max-width: 719px)';

function watch(changed: () => void) {
  const media = window.matchMedia(PHONE);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
}

/** Whether the window is as narrow as a phone's, where the sidebar becomes a sheet. */
export function usePhone(): boolean {
  return useSyncExternalStore(
    watch,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}
