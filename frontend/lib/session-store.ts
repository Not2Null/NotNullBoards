'use client';

import { create } from 'zustand';
import { api, ApiError } from './api';
import { boardStore } from './board-store';
import { realtime } from './realtime';
import { useToasts } from './toast-store';
import type { User, WorkspaceRef } from './types';
import { useWorkspaces } from './workspace-store';

type Status = 'loading' | 'anon' | 'authed' | 'offline';

type SessionState = {
  status: Status;
  user: User | null;
  workspaces: WorkspaceRef[];
  load: () => Promise<void>;
  setSignedIn: (user: User) => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Where the app sends the person now that nobody is signed in. Null: to sign in, and back to the same page. */
  exit: string | null;
  /** The account is gone, so there is nothing to sign out of. */
  forget: (exit: string) => void;
  setUser: (user: User) => void;
};

type Me = { user: User; workspaces: WorkspaceRef[] };

const RETRY_MS = 4000;
const signedOut = (err: unknown) => err instanceof ApiError && err.status === 401;

export const useSession = create<SessionState>((set, get) => {
  /** Goes up whenever another person (or nobody) takes over the tab. Answers to older questions are dropped. */
  let turn = 0;
  let again: ReturnType<typeof setTimeout> | undefined;

  /** What is in memory belongs to one person. The next one must not find it. */
  function become(user: User | null, workspaces?: WorkspaceRef[]) {
    if (get().user?.id !== user?.id) {
      turn += 1;
      realtime.stop();
      boardStore.getState().reset();
      useWorkspaces.getState().reset();
      useToasts.setState({ toasts: [] });
      set({ workspaces: [] });
    }
    clearTimeout(again);
    set({ status: user ? 'authed' : 'anon', user, ...(workspaces ? { workspaces } : {}), ...(user ? { exit: null } : {}) });
    if (user) realtime.start();
  }

  return {
    status: 'loading',
    user: null,
    workspaces: [],
    exit: null,

    async load() {
      const asked = turn;
      try {
        const me = await api<Me>('/me');
        if (asked === turn) become(me.user, me.workspaces);
      } catch (err) {
        if (asked !== turn) return;
        if (signedOut(err)) return become(null);
        // Only a 401 says that nobody is signed in. Anything else says nothing about it, so keep asking.
        if (get().status !== 'authed') set({ status: 'offline' });
        clearTimeout(again);
        again = setTimeout(() => void get().load(), RETRY_MS);
      }
    },

    async setSignedIn(user) {
      become(user);
      await get().refreshWorkspaces();
    },

    async refreshWorkspaces() {
      const asked = turn;
      try {
        const me = await api<Me>('/me');
        if (asked === turn) become(me.user, me.workspaces);
      } catch (err) {
        if (asked === turn && signedOut(err)) become(null);
        /* otherwise keep what we have */
      }
    },

    setUser(user) {
      set({ user });
    },

    forget(exit) {
      set({ exit });
      become(null);
    },

    async signOut() {
      try {
        await api('/auth/logout', { method: 'POST', body: {} });
      } catch (err) {
        if (!signedOut(err)) throw err; // the session still exists, so don't claim otherwise
      }
      become(null);
    },
  };
});
