'use client';

import { useRouter } from 'next/navigation';
import { createContext, createElement, Fragment, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { setActiveLocale } from '@/lib/i18n/active';
import { parts, translator } from '@/lib/i18n/core';
import { directionOf, LOCALE_COOKIE, type Locale } from '@/lib/i18n/locale';
import type { English, Key } from '@/lib/i18n/messages';
import type { Args } from '@/lib/i18n/types';

const Context = createContext<{ locale: Locale; setLocale: (next: Locale) => void }>({ locale: 'en', setLocale: () => {} });

export function LocaleProvider({ locale: fromServer, children }: { locale: Locale; children: ReactNode }) {
  const router = useRouter();
  const [locale, set] = useState(fromServer);
  const [seen, setSeen] = useState(fromServer);
  if (fromServer !== seen) {
    setSeen(fromServer);
    set(fromServer);
  }
  if (typeof window !== 'undefined') setActiveLocale(locale);

  // Nothing is reloaded or remounted, so typed text stays. The refresh brings the new page titles from the server.
  const setLocale = useCallback(
    (next: Locale) => {
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = next;
      document.documentElement.dir = directionOf(next);
      setActiveLocale(next);
      set(next);
      router.refresh();
    },
    [router],
  );

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useLocale() {
  return useContext(Context);
}

/** The words, dates and numbers of the reader's language. */
export function useT() {
  const { locale } = useContext(Context);
  return useMemo(
    () => ({
      ...translator(locale),
      /** Like t, for sentences with elements in them, such as a link. */
      rich<K extends Key>(key: K, ...args: Args<English[K], ReactNode>): ReactNode {
        return parts(locale, key, args[0] as Record<string, unknown> | undefined).map((piece, i) => createElement(Fragment, { key: i }, piece as ReactNode));
      },
    }),
    [locale],
  );
}
