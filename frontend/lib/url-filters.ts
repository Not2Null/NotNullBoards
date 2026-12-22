'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { writeFilters, type Filters } from './filters';

const URL_EVENT = 'tickln:url';

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange);
  window.addEventListener(URL_EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(URL_EVENT, onChange);
  };
}

/**
 * Write filters or sort into the address bar without a navigation. Our own writes are announced
 * with an event, because the app router does not re-read the query after a raw replaceState.
 */
export function updateUrl(patch: Partial<Filters>) {
  const next = writeFilters(new URLSearchParams(window.location.search), patch);
  const qs = next.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  window.dispatchEvent(new Event(URL_EVENT));
}

/** Takes every filter and the search away, and leaves the sort as it is. */
export const clearFilters = () => updateUrl({ q: '', person: '', label: '', priority: '', due: 'any' });

/** The current query string, kept in step with both real navigations and updateUrl(). */
export function useLiveSearchParams(): URLSearchParams {
  useSearchParams(); // subscribes this component to router navigations as well
  const search = useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => '',
  );
  return useMemo(() => new URLSearchParams(search), [search]);
}
