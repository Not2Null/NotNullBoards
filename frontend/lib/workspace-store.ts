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
};

export const useWorkspaces = create<State>((set, get) => ({
  byId: {},
  async load(id) {
    set({ byId: { ...get().byId, [id]: { data: get().byId[id]?.data ?? null, error: null, loading: true } } });
    try {
      const data = await api<WorkspaceDetail>(`/workspaces/${id}`);
      set({ byId: { ...get().byId, [id]: { data, error: null, loading: false } } });
    } catch (err) {
      set({ byId: { ...get().byId, [id]: { data: get().byId[id]?.data ?? null, error: describeError(err), loading: false } } });
    }
  },
  async refresh(id) {
    if (get().byId[id]) await get().load(id);
  },
}));
