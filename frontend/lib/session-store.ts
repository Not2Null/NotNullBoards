'use client';

import { create } from 'zustand';
import { api, ApiError, NetworkError } from './api';
import { realtime } from './realtime';
import type { User, WorkspaceRef } from './types';

type Status = 'loading' | 'anon' | 'authed' | 'offline';

type SessionState = {
  status: Status;
  user: User | null;
  workspaces: WorkspaceRef[];
  load: () => Promise<void>;
  setSignedIn: (user: User) => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: User) => void;
};

type Me = { user: User; workspaces: WorkspaceRef[] };

export const useSession = create<SessionState>((set, get) => ({
  status: 'loading',
  user: null,
  workspaces: [],

  async load() {
    try {
      const me = await api<Me>('/me');
      set({ status: 'authed', user: me.user, workspaces: me.workspaces });
      realtime.start();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) set({ status: 'anon', user: null, workspaces: [] });
      else if (err instanceof NetworkError) set({ status: 'offline' });
      else set({ status: 'anon', user: null, workspaces: [] });
    }
  },

  async setSignedIn(user) {
    set({ status: 'authed', user });
    await get().refreshWorkspaces();
    realtime.start();
  },

  async refreshWorkspaces() {
    try {
      const me = await api<Me>('/me');
      set({ user: me.user, workspaces: me.workspaces, status: 'authed' });
    } catch {
      /* keep what we have; the next action will tell the user if the session ended */
    }
  },

  setUser(user) {
    set({ user });
  },

  async signOut() {
    try {
      await api('/auth/logout', { method: 'POST', body: {} });
    } finally {
      realtime.stop();
      set({ status: 'anon', user: null, workspaces: [] });
    }
  },
}));
