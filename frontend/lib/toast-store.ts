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
  /** While someone is on the messages, none of them goes away by itself. */
  hold: (held: boolean) => void;
};

// What is left of each message's time, and the timer that is running it down.
const clocks = new Map<string, { left: number; since: number; timer?: ReturnType<typeof setTimeout> }>();
let holding = false;

function run(id: string) {
  const clock = clocks.get(id);
  if (!clock || holding) return;
  clock.since = Date.now();
  clock.timer = setTimeout(() => useToasts.getState().dismiss(id), clock.left);
}

/** Short messages at the bottom of the screen. Undo toasts stay longer. */
export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push(t, ttlMs = 5000) {
    const id = newId();
    set({ toasts: [...get().toasts.slice(-2), { ...t, id }] });
    if (ttlMs > 0) {
      clocks.set(id, { left: ttlMs, since: Date.now() });
      run(id);
    }
    return id;
  },
  dismiss(id) {
    clearTimeout(clocks.get(id)?.timer);
    clocks.delete(id);
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
    if (get().toasts.length === 0) holding = false;
  },
  hold(held) {
    if (held === holding) return;
    holding = held;
    for (const [id, clock] of clocks) {
      if (!held) run(id);
      else {
        clearTimeout(clock.timer);
        clock.left = Math.max(2000, clock.left - (Date.now() - clock.since));
      }
    }
  },
}));

export function toast(message: string, opts: { tone?: 'info' | 'error'; action?: Toast['action']; ttlMs?: number } = {}) {
  return useToasts.getState().push({ message, tone: opts.tone ?? 'info', action: opts.action }, opts.ttlMs);
}
