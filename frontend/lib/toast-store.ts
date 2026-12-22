'use client';

import { create } from 'zustand';
import { newId } from './ids';

export type Toast = {
  id: string;
  message: string;
  tone: 'info' | 'error';
  action?: { label: string; run: () => void | Promise<void> };
};

type ToastState = {
  toasts: Toast[];
  push: (t: Omit<Toast, 'id'>, ttlMs?: number) => string;
  dismiss: (id: string) => void;
};

/** Short messages at the bottom of the screen. Undo toasts stay longer. */
export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push(t, ttlMs = 5000) {
    const id = newId();
    set({ toasts: [...get().toasts.slice(-2), { ...t, id }] });
    if (ttlMs > 0) setTimeout(() => get().dismiss(id), ttlMs);
    return id;
  },
  dismiss(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
}));

export function toast(message: string, opts: { tone?: 'info' | 'error'; action?: Toast['action']; ttlMs?: number } = {}) {
  return useToasts.getState().push({ message, tone: opts.tone ?? 'info', action: opts.action }, opts.ttlMs);
}
