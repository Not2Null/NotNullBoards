'use client';

import { create } from 'zustand';
import { api } from './api';
import { realtime } from './realtime';

type State = {
  /** How many updates I haven't read. */
  unread: number;
  /** Ask once. The socket keeps it current after that. */
  load: () => Promise<void>;
  set: (unread: number) => void;
};

export const useUnread = create<State>((set, get) => {
  // Goes up with every number that arrives, so that a slow answer can't overwrite a newer one.
  let turn = 0;
  return {
    unread: 0,
    async load() {
      const asked = (turn += 1);
      try {
        const answer = await api<{ unread: number }>('/updates', { query: { limit: 1 } });
        if (asked === turn) set({ unread: answer.unread });
      } catch {
        // The number stays as it was; the next event or reconnect brings it up to date.
      }
    },
    set(unread) {
      turn += 1;
      if (unread !== get().unread) set({ unread });
    },
  };
});

/** Keeps the number current while somebody is signed in. Returns how to stop. */
export function watchUnread(): () => void {
  useUnread.getState().set(0);
  void useUnread.getState().load();
  let wasAway = false;
  const offs = [
    realtime.on('updates', (unread) => useUnread.getState().set(unread)),
    realtime.on('connected', (connected) => {
      // What happened while away was never sent, so ask again after coming back.
      if (!connected) wasAway = true;
      else if (wasAway) {
        wasAway = false;
        void useUnread.getState().load();
      }
    }),
  ];
  return () => {
    offs.forEach((off) => off());
    useUnread.getState().set(0);
  };
}
