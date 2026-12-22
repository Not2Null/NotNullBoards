'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

export type OpenSession = { id: string; current: boolean; browser: string | null; system: string | null; createdAt: string; seenAt: string };
export type Fate = { id: string; name: string; fate: 'deleted' | 'left' | 'blocked' };
export type AccountDetails = { emailConfirmed: boolean; sessions: OpenSession[]; ifDeleted: Fate[] };

/** What only the account page needs. Read again whenever somebody comes back to the page, from a message or from another device. */
export function useAccountDetails() {
  const [details, setDetails] = useState<AccountDetails | null>(null);
  const [error, setError] = useState<unknown>(null);
  const read = useCallback(
    () =>
      api<AccountDetails>('/me/account').then(
        (d) => {
          setDetails(d);
          setError(null);
        },
        (err: unknown) => setError(err),
      ),
    [],
  );
  useEffect(() => {
    void read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [read]);
  /** What the server says would happen now, when that isn't what was on the page. */
  const correct = useCallback((ifDeleted: Fate[]) => setDetails((d) => d && { ...d, ifDeleted }), []);
  return { details, error, read, correct };
}
