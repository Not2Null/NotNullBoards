'use client';

import { create } from 'zustand';

/**
 * connecting: first attempt. live: socket up. reconnecting: was live, now down (show the quiet notice).
 * blocked: the server answers, but live updates don't get through. Changes can still be made.
 */
export type Connection = 'connecting' | 'live' | 'reconnecting' | 'blocked';

type ConnectionStore = {
  state: Connection;
  everLive: boolean;
  set: (connected: boolean) => void;
  block: () => void;
  /** The browser itself says that there is no network. */
  offline: () => void;
};

export const useConnection = create<ConnectionStore>((set, get) => ({
  state: 'connecting',
  everLive: false,
  set(connected) {
    if (connected) set({ state: 'live', everLive: true });
    // While it is blocked, every new attempt fails too. That is no news.
    else if (get().state !== 'blocked') get().offline();
  },
  block: () => set({ state: 'blocked' }),
  offline: () => set({ state: get().everLive ? 'reconnecting' : 'connecting' }),
}));
