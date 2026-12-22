'use client';

import { create } from 'zustand';

const KEY = 'tickln-sidebar';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(KEY) === 'collapsed';
  } catch {
    return false;
  }
}

/** Layout preferences only. Nothing here is a credential or a record. */
export const useUi = create<{
  collapsed: boolean;
  drawer: boolean;
  setCollapsed: (v: boolean) => void;
  setDrawer: (v: boolean) => void;
}>((set) => ({
  collapsed: false,
  drawer: false,
  setCollapsed(v) {
    try {
      localStorage.setItem(KEY, v ? 'collapsed' : 'open');
    } catch {
      /* private mode: keep the choice for this visit only */
    }
    set({ collapsed: v });
  },
  setDrawer(v) {
    set({ drawer: v });
  },
}));

export function hydrateUi() {
  useUi.setState({ collapsed: readCollapsed() });
}
