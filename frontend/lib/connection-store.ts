'use client';

import { create } from 'zustand';

/**
 * connecting: first attempt. live: socket up. reconnecting: was live, now down (show the quiet notice).
 */
export type Connection = 'connecting' | 'live' | 'reconnecting';

export const useConnection = create<{ state: Connection; everLive: boolean; set: (c: boolean) => void }>((set, get) => ({
  state: 'connecting',
  everLive: false,
  set(connected) {
    if (connected) set({ state: 'live', everLive: true });
    else set({ state: get().everLive ? 'reconnecting' : 'connecting' });
  },
}));
