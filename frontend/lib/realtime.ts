'use client';

import { io, type Socket } from 'socket.io-client';
import type { BoardEvent } from './types';

type Channels = {
  connected: (connected: boolean) => void;
  event: (e: BoardEvent) => void;
  presence: (boardId: string, userIds: string[]) => void;
  workspace: (workspaceId: string) => void;
  removed: (workspaceId: string) => void;
  /** How many of my updates are unread, sent whenever one is added, read or removed. */
  updates: (unread: number) => void;
  unauthorized: () => void;
};

type JoinResult = { ok: true; seq: number } | { ok: false; code: string };

type AnyFn = (...args: never[]) => void;

/**
 * One socket per browser tab, same origin, cookies included. Board rooms are joined on demand; the
 * current board is re-joined after every reconnect so the client can ask for what it missed.
 */
class Realtime {
  private socket: Socket | null = null;
  private wantBoard: string | null = null;
  private listeners: Partial<Record<keyof Channels, Set<AnyFn>>> = {};
  connected = false;

  on<K extends keyof Channels>(channel: K, fn: Channels[K]): () => void {
    const set = (this.listeners[channel] ??= new Set<AnyFn>());
    const f = fn as unknown as AnyFn;
    set.add(f);
    // A late subscriber would otherwise miss a connect that already happened. Deferred, because a store may subscribe while it is still being created.
    if (channel === 'connected') queueMicrotask(() => (fn as Channels['connected'])(this.connected));
    return () => {
      set.delete(f);
    };
  }

  private emit<K extends keyof Channels>(channel: K, ...args: Parameters<Channels[K]>) {
    const set = this.listeners[channel];
    set?.forEach((fn) => {
      try {
        (fn as unknown as (...a: Parameters<Channels[K]>) => void)(...args);
      } catch (err) {
        console.error(err);
      }
    });
  }

  /** Connect once. Safe to call many times. */
  start(): Socket {
    if (this.socket) {
      // A socket that was refused doesn't try again by itself.
      if (!this.socket.connected && !this.socket.active) this.socket.connect();
      return this.socket;
    }
    const s = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
    });
    this.socket = s;

    s.on('connect', () => {
      this.connected = true;
      this.emit('connected', true);
    });
    s.on('disconnect', (reason) => {
      this.connected = false;
      this.emit('connected', false);
      // Socket.IO doesn't come back by itself when the server closed the connection (session ended, or a restart).
      // Trying once more either works or tells us that nobody is signed in any longer.
      if (reason === 'io server disconnect') this.retryLater();
    });
    s.on('connect_error', (err) => {
      this.connected = false;
      this.emit('connected', false);
      if (err.message === 'UNAUTHENTICATED') this.emit('unauthorized');
      else if (!s.active) this.retryLater(); // the server answered, but couldn't check the session
    });
    s.on('event', (e: BoardEvent) => this.emit('event', e));
    s.on('presence', (p: { boardId: string; userIds: string[] }) => this.emit('presence', p.boardId, p.userIds));
    s.on('workspace', (p: { workspaceId: string }) => this.emit('workspace', p.workspaceId));
    s.on('removed', (p: { workspaceId: string }) => this.emit('removed', p.workspaceId));
    s.on('updates', (p: { unread: number }) => this.emit('updates', p.unread));
    return s;
  }

  /** Join a board room. Resolves with the server's current sequence number. */
  join(boardId: string): Promise<JoinResult> {
    this.wantBoard = boardId;
    const s = this.start();
    if (!s.connected) return Promise.resolve({ ok: false, code: 'OFFLINE' });
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, code: 'TIMEOUT' }), 5000);
      s.emit('board:join', { boardId }, (ack: JoinResult) => {
        clearTimeout(timer);
        resolve(ack);
      });
    });
  }

  leave(boardId: string) {
    if (this.wantBoard === boardId) this.wantBoard = null;
    this.socket?.emit('board:leave', { boardId });
  }

  private retryLater() {
    const s = this.socket;
    setTimeout(() => {
      if (s && s === this.socket && !s.connected) s.connect();
    }, 1500);
  }

  /** Drop the current connection and open a new one. Used when the browser says it is back online, since a socket can look alive for a while after a network loss. */
  reconnect() {
    const s = this.socket;
    if (!s) return;
    if (s.connected) s.disconnect();
    s.connect();
  }

  /** Forget the socket on sign-out so the next sign-in starts clean. */
  stop() {
    this.wantBoard = null;
    this.socket?.disconnect();
    this.socket = null;
    this.connected = false;
  }
}

export const realtime = new Realtime();
