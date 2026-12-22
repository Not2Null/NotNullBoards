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
  /** The server answers, but WebSocket doesn't get through: a proxy or a browser extension is in the way. */
  blocked: () => void;
};

type JoinResult = { ok: true; seq: number } | { ok: false; code: string };

type AnyFn = (...args: never[]) => void;

/**
 * Gives up an attempt that hangs. The library forgets it without closing it, and a browser makes one handshake with a
 * server at a time, so every later attempt would wait behind it.
 */
const dropAttempt = (s: Socket) => void s.io.engine?.transport?.close();

/**
 * One socket per browser tab, same origin, cookies included. Board rooms are joined on demand; the
 * current board is re-joined after every reconnect so the client can ask for what it missed.
 */
class Realtime {
  private socket: Socket | null = null;
  private wantBoard: string | null = null;
  private listeners: Partial<Record<keyof Channels, Set<AnyFn>>> = {};
  /** Attempts in a row that didn't get through. */
  private failed = 0;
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
      // WebSocket only: long polling would need all requests of a tab to reach the same API process.
      transports: ['websocket'],
      timeout: 8000,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
    });
    this.socket = s;

    s.on('connect', () => {
      this.connected = true;
      this.failed = 0;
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
      if (err.message === 'UNAUTHENTICATED') return this.emit('unauthorized');
      if (err.message === 'timeout') dropAttempt(s);
      this.failed += 1;
      // One refusal can be a server that is starting. Silence until the time is up is how a proxy blocks.
      if (err.message === 'timeout') this.failed = Math.max(this.failed, 2);
      if (this.failed >= 2) void this.askWhy();
      if (s.active) return;
      this.retryLater(); // the server answered, but couldn't check the session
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

  /** Without a connection either the server is away, or only WebSocket is. An ordinary request tells which. */
  private async askWhy() {
    const answers = await fetch('/api/health', { cache: 'no-store' }).then((r) => r.ok, () => false);
    if (answers && this.socket && !this.connected && this.failed >= 2) this.emit('blocked');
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
    if (!s.connected) dropAttempt(s);
    s.disconnect();
    s.connect();
  }

  /** Forget the socket on sign-out so the next sign-in starts clean. */
  stop() {
    this.wantBoard = null;
    this.socket?.disconnect();
    this.socket = null;
    this.connected = false;
    this.failed = 0;
  }
}

export const realtime = new Realtime();
