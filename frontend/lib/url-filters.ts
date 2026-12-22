'use client';

import { writeFilters, type Filters } from './filters';

/**
 * Write filters or sort into the address bar without a navigation. The app router picks up
 * replaceState, so useSearchParams stays in step and no request is made.
 */
export function updateUrl(patch: Partial<Filters>) {
  const next = writeFilters(new URLSearchParams(window.location.search), patch);
  const qs = next.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
}
