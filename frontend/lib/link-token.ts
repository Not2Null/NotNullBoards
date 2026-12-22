'use client';

import { useSyncExternalStore } from 'react';

const onHash = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

/** The secret of a link from a message or an invitation. It stands after #, which no browser sends to a server. Null until the page runs. */
export const useLinkToken = () =>
  useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => null,
  );
