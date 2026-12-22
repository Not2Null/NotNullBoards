'use client';

import { useSyncExternalStore } from 'react';

/** The same edge as the stylesheets: below it the board shows one list at a time. */
export const PHONE = '(max-width: 719px)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia(PHONE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
}
