'use client';

import { create } from 'zustand';
import { api, describeError } from './api';
import type { WorkspaceDetail } from './types';

type Entry = { data: WorkspaceDetail | null; error: string | null; loading: boolean };

type State = {
  byId: Record<string, Entry>;
  /** Fetch (or re-fetch) a workspace's members, boards and labels. */
  load: (id: string) => Promise<void>;
  /** Refresh only if something already asked for it, so unseen workspaces cost nothing. */
  refresh: (id: string) => Promise<void>;
  /** After time without a connection: forget the workspaces that are no longer `mine`, read the others again. */
  refreshAll: (mine: string[]) => Promise<void>;
  /** Forget everything, for the next person on this tab. */
  reset: () => void;
};

export const useWorkspaces = create<State>((set, get) => {
  // The newest request per workspace. An older answer that comes late is dropped.
  let latest: Record<string, symbol> = {};
  return {
    byId: {},
    async load(id) {
      const mine = (latest[id] = Symbol());
      set({ byId: { ...get().byId, [id]: { data: get().byId[id]?.data ?? null, error: null, loading: true } } });
      let entry: Entry;
      try {
        entry = { data: await api<WorkspaceDetail>(`/workspaces/${id}`), error: null, loading: false };
      } catch (err) {
        entry = { data: get().byId[id]?.data ?? null, error: describeError(err), loading: false };
      }
      if (latest[id] === mine) set({ byId: { ...get().byId, [id]: entry } });
    },
    async refresh(id) {
      if (get().byId[id]) await get().load(id);
    },
    async refreshAll(mine) {
      const keep = Object.entries(get().byId).filter(([id]) => mine.includes(id));
      set({ byId: Object.fromEntries(keep) });
      await Promise.all(keep.map(([id]) => get().load(id)));
    },
    reset() {
      latest = {};
      set({ byId: {} });
    },
  };
});
