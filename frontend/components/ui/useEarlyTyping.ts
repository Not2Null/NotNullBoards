'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

const never = () => () => {};

/** False while the page from the server is being brought to life, true everywhere else. */
export function useReady(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}

/**
 * Keeps what was typed, or filled in by a password manager, into a field of the server's page before its script arrived.
 * React empties such a field while bringing it to life, since its state is still empty. So the text is read just before that,
 * while the field is first drawn, and put back afterwards as if it were typed, which tells the state about it.
 */
export function useEarlyTyping(id: string) {
  const [early] = useState(() => (typeof document === 'undefined' ? '' : ((document.getElementById(id) as HTMLInputElement | null)?.value ?? '')));
  useEffect(() => {
    const field = document.getElementById(id) as HTMLInputElement | null;
    // Something else in it means that the person has gone on typing since, and React has heard that.
    if (!early || !field || (field.value && field.value !== early)) return;
    // React only hears of a change from what it last saw. So it is shown an empty field first, and the text is then set
    // the way the browser itself would, past React's own record of it.
    field.value = '';
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, early);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }, [early, id]);
}
