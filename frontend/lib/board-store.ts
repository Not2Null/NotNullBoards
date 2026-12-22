'use client';

import { create } from 'zustand';
import { api, ApiError, describeError } from './api';
import {
  omit,
  applyEvents,
  changedFields,
  emptyBoard,
  fromSnapshot,
  listPositionAfter,
  positionAfter,
  predecessorId,
  putList,
  putTask,
  tasksInList,
  type BoardState,
} from './board-core';
import { newId } from './ids';
import { createInOrder } from './in-order';
import { realtime } from './realtime';
import { toast } from './toast-store';
import type { Activity, BoardEvent, BoardSnapshot, BoardSummary, Comment, List, Task } from './types';

export type Detail = {
  task: Task | null;
  comments: Comment[];
  activity: Activity[];
  loaded: boolean;
  error: string | null;
};

export type SaveResult =
  | { kind: 'saved'; task: Task }
  | { kind: 'conflict'; current: Task; changed: string[] }
  | { kind: 'error'; message: string };

export type Outcome = { ok: true } | { ok: false; message: string };

type BoardStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error';

export type BoardStore = BoardState & {
  status: BoardStatus;
  loadError: string | null;
  /** True only when the socket is connected, joined and caught up. */
  live: boolean;
  userId: string | null;
  detail: Record<string, Detail>;
  /** mutationId -> temporary task id, for quick-add slips waiting for the server */
  tempIds: Record<string, string>;

  open: (boardId: string, userId: string) => Promise<void>;
  close: () => void;
  reload: () => Promise<void>;

  moveTask: (taskId: string, listId: string, afterId: string | null, isUndo?: boolean) => Promise<void>;
  createTask: (listId: string, title: string) => Promise<Outcome>;
  /** `seen` is the task version from when the person began to type; without it, the version on the screen now. */
  saveTask: (taskId: string, patch: Partial<Task>, seen?: number) => Promise<SaveResult>;
  archiveTask: (taskId: string) => Promise<void>;
  restoreTask: (taskId: string, version: number) => Promise<Outcome>;

  createList: (name: string) => Promise<Outcome>;
  renameList: (listId: string, name: string) => Promise<Outcome>;
  moveList: (listId: string, afterId: string | null) => Promise<void>;
  archiveList: (listId: string) => Promise<void>;
  restoreList: (listId: string) => Promise<Outcome>;

  renameBoard: (name: string) => Promise<Outcome>;
  setBoardArchived: (archived: boolean) => Promise<Outcome>;

  loadDetail: (taskId: string) => Promise<void>;
  addComment: (taskId: string, body: string) => Promise<Outcome>;
  deleteComment: (taskId: string, commentId: string) => Promise<void>;
};

/** Put a task wherever it belongs: the board (if unarchived) and the open detail (if any). */
function putAny(s: BoardStore, task: Task): Partial<BoardStore> {
  const next = putTask(s, task);
  const d = s.detail[task.id];
  const detail =
    d && (!d.task || d.task.version <= task.version)
      ? { ...s.detail, [task.id]: { ...d, task } }
      : s.detail;
  return { tasks: next.tasks, detail };
}

export const boardStore = create<BoardStore>((set, get) => {
  let queue: BoardEvent[] = [];
  /** The board that is being caught up, if any. Another board never waits for it. */
  let syncing: string | null = null;
  const inOrder = createInOrder();
  const detailTimers: Record<string, ReturnType<typeof setTimeout>> = {};

  /** Apply queued live events in sequence. A gap hands the rest to a catch-up request. */
  function drain() {
    const s = get();
    if (syncing === s.boardId || s.status !== 'ready' || queue.length === 0) return;
    const batch = queue;
    queue = [];
    const relevant = batch.filter((e) => e.boardId === s.boardId);
    const res = applyEvents(s, relevant);
    set({ ...res.state });
    for (const e of relevant) sideEffects(e);
    if (res.gap) {
      queue = [...res.rest, ...queue];
      void catchUp();
    }
  }

  function sideEffects(e: BoardEvent) {
    const s = get();
    if (e.type === 'task') {
      const mid = e.mutationId;
      if (mid && s.tempIds[mid]) {
        const tmp = s.tempIds[mid]!;
        set({ tasks: omit(s.tasks, tmp), tempIds: omit(s.tempIds, mid) });
      }
      if (s.detail[e.task.id]) scheduleDetailRefresh(e.task.id);
    }
    if (e.type === 'comment' || e.type === 'comment-removed') {
      const taskId = e.type === 'comment' ? e.comment.taskId : e.taskId;
      const d = s.detail[taskId];
      if (d?.loaded) {
        if (e.type === 'comment') {
          if (!d.comments.some((c) => c.id === e.comment.id)) {
            // My own comment may arrive before its POST answers: take the place of the optimistic copy instead of showing both.
            const pending = d.comments.findIndex((c) => c.id.startsWith('tmp-') && c.userId === e.comment.userId && c.body === e.comment.body);
            const comments = pending >= 0 ? d.comments.map((c, i) => (i === pending ? e.comment : c)) : [...d.comments, e.comment];
            set({ detail: { ...s.detail, [taskId]: { ...d, comments } } });
          }
        } else {
          set({ detail: { ...s.detail, [taskId]: { ...d, comments: d.comments.filter((c) => c.id !== e.id) } } });
        }
      }
    }
  }

  function sendPatch(taskId: string, seen: number, patch: Partial<Task>, mutationId: string) {
    return inOrder.run(taskId, async () => {
      const version = inOrder.versionFor(taskId, seen);
      const answer = await api<{ task: Task }>(`/tasks/${taskId}`, { method: 'PATCH', body: { version, ...patch }, mutationId });
      inOrder.saved(taskId, version, answer.task.version);
      return answer;
    });
  }

  function scheduleDetailRefresh(taskId: string) {
    clearTimeout(detailTimers[taskId]);
    detailTimers[taskId] = setTimeout(() => void get().loadDetail(taskId), 250);
  }

  /** Get back in step after a gap, a reconnect, or a join that reports a newer sequence number. */
  async function catchUp() {
    const { boardId, seq } = get();
    if (syncing === boardId) return;
    syncing = boardId;
    const finished = () => {
      if (syncing === boardId) syncing = null;
    };
    try {
      const r = await api<{ seq: number; events: BoardEvent[] } | BoardSnapshot>(`/boards/${boardId}`, { query: { since: seq } });
      if (get().boardId !== boardId) return finished();
      if ('events' in r) {
        const res = applyEvents(get(), r.events);
        set({ ...res.state });
        for (const e of r.events) sideEffects(e);
      } else {
        set({ ...fromSnapshot(r, boardId), presence: get().presence });
        // The snapshot doesn't say what happened to the task that is open, so read it again.
        for (const taskId of Object.keys(get().detail)) scheduleDetailRefresh(taskId);
      }
    } catch (err) {
      finished();
      if (get().boardId !== boardId) return;
      if (err instanceof ApiError && err.status === 404) return set({ status: 'missing', live: false });
      if (err instanceof ApiError && err.status === 401) return set({ live: false });
      setTimeout(() => {
        if (get().boardId === boardId && get().live) void catchUp();
      }, 2000);
      return;
    }
    finished();
    drain();
  }

  async function joinAndCatchUp(boardId: string) {
    const ack = await realtime.join(boardId);
    if (get().boardId !== boardId) return;
    if (ack.ok) {
      set({ live: true });
      if (ack.seq > get().seq) await catchUp();
      else drain();
    } else {
      set({ live: false });
    }
  }

  // Module-level wiring: one listener set for the whole tab.
  realtime.on('event', (e) => {
    queue.push(e);
    drain();
  });
  realtime.on('presence', (boardId, userIds) => {
    if (boardId === get().boardId) set({ presence: userIds });
  });
  realtime.on('connected', (connected) => {
    if (!connected) {
      set({ live: false });
      return;
    }
    const { boardId, status } = get();
    if (boardId && status === 'ready') void joinAndCatchUp(boardId);
  });

  return {
    ...emptyBoard(''),
    status: 'idle',
    loadError: null,
    live: false,
    userId: null,
    detail: {},
    tempIds: {},

    async open(boardId, userId) {
      if (get().boardId === boardId && get().status === 'ready') {
        void joinAndCatchUp(boardId);
        return;
      }
      if (get().boardId && get().boardId !== boardId) realtime.leave(get().boardId);
      queue = [];
      set({ ...emptyBoard(boardId), status: 'loading', loadError: null, live: false, userId, detail: {}, tempIds: {} });
      try {
        const snap = await api<BoardSnapshot>(`/boards/${boardId}`);
        if (get().boardId !== boardId) return;
        set({ ...fromSnapshot(snap, boardId), status: 'ready' });
        drain();
        void joinAndCatchUp(boardId);
      } catch (err) {
        if (get().boardId !== boardId) return;
        if (err instanceof ApiError && err.code === 'NOT_FOUND') set({ status: 'missing' });
        else set({ status: 'error', loadError: describeError(err) });
      }
    },

    close() {
      const id = get().boardId;
      if (id) realtime.leave(id);
      set({ live: false });
    },

    async reload() {
      const id = get().boardId;
      if (!id) return;
      set({ status: 'loading', loadError: null });
      try {
        const snap = await api<BoardSnapshot>(`/boards/${id}`);
        if (get().boardId !== id) return;
        set({ ...fromSnapshot(snap, id), status: 'ready' });
        void joinAndCatchUp(id);
      } catch (err) {
        set({ status: 'error', loadError: describeError(err) });
      }
    },

    // ----- tasks -----

    async moveTask(taskId, listId, afterId, isUndo = false) {
      const s = get();
      const before = s.tasks[taskId];
      if (!before) return;
      const cameAfter = predecessorId(s, taskId);
      const position = positionAfter(s, listId, taskId, afterId);
      const moved: Task = { ...before, listId, position };
      const mid = newId();
      set({ tasks: putTask(s, moved).tasks });
      try {
        const r = await inOrder.run(taskId, async () => {
          const seen = inOrder.versionFor(taskId, before.version);
          const answer = await api<{ task: Task }>(`/tasks/${taskId}/move`, { method: 'POST', body: { listId, afterId }, mutationId: mid });
          inOrder.saved(taskId, seen, answer.task.version);
          return answer;
        });
        set(putAny(get(), r.task));
        // Moving inside a list is easy to put right by hand; a wrong list is easy to miss.
        if (!isUndo && listId !== before.listId) {
          toast(`Moved “${before.title}” to ${s.lists[listId]?.name ?? 'another list'}.`, {
            ttlMs: 6000,
            action: { label: 'Undo', run: () => get().moveTask(taskId, before.listId, cameAfter, true) },
          });
        }
      } catch (err) {
        const cur = get().tasks[taskId];
        // Put it back only if nobody else has changed it since our optimistic move.
        if (cur && cur.version === before.version) set(putAny(get(), before));
        toast(`Couldn't move “${before.title}”. ${describeError(err).includes('offline') ? 'You are offline.' : 'It was put back.'}`, { tone: 'error' });
      }
    },

    async createTask(listId, title) {
      const s = get();
      const tmpId = `tmp-${newId()}`;
      const siblings = tasksInList(s, listId);
      const position = positionAfter(s, listId, tmpId, siblings.at(-1)?.id ?? null);
      const now = new Date().toISOString();
      const temp: Task = {
        id: tmpId, number: 0, boardId: s.boardId, listId, position, version: 0, title, description: '',
        priority: 'none', dueOn: null, assigneeIds: [], labelIds: [], checklist: [], commentCount: 0,
        archived: false, createdBy: s.userId ?? '', createdAt: now, updatedAt: now,
      };
      const mid = newId();
      set({ tasks: { ...s.tasks, [tmpId]: temp }, tempIds: { ...s.tempIds, [mid]: tmpId } });
      try {
        const r = await api<{ task: Task }>(`/lists/${listId}/tasks`, { method: 'POST', body: { title }, mutationId: mid });
        set({ tasks: omit(get().tasks, tmpId), tempIds: omit(get().tempIds, mid) });
        set(putAny(get(), r.task));
        return { ok: true };
      } catch (err) {
        set({ tasks: omit(get().tasks, tmpId), tempIds: omit(get().tempIds, mid) });
        return { ok: false, message: describeError(err) };
      }
    },

    async saveTask(taskId, patch, seen) {
      const base = get().tasks[taskId] ?? get().detail[taskId]?.task;
      if (!base) return { kind: 'error', message: 'That task no longer exists.' };
      const mid = newId();
      set(putAny(get(), { ...base, ...patch } as Task));
      try {
        const r = await sendPatch(taskId, seen ?? base.version, patch, mid);
        set(putAny(get(), r.task));
        return { kind: 'saved', task: r.task };
      } catch (err) {
        if (err instanceof ApiError && err.code === 'TASK_STALE' && err.current) {
          const current = err.current as Task;
          set(putAny(get(), current));
          return { kind: 'conflict', current, changed: changedFields({ ...current, ...patch }, current) };
        }
        const cur = get().tasks[taskId] ?? get().detail[taskId]?.task;
        if (cur && cur.version === base.version) set(putAny(get(), base));
        return { kind: 'error', message: describeError(err) };
      }
    },

    async archiveTask(taskId) {
      const base = get().tasks[taskId];
      if (!base) return;
      set(putAny(get(), { ...base, archived: true }));
      const mid = newId();
      try {
        const r = await sendPatch(taskId, base.version, { archived: true }, mid);
        set(putAny(get(), r.task));
        toast(`Archived “${base.title}”.`, {
          ttlMs: 8000,
          action: {
            label: 'Undo',
            run: async () => {
              const out = await get().restoreTask(taskId, r.task.version);
              if (out.ok) toast(`Restored “${base.title}”.`);
              else toast(out.message, { tone: 'error' });
            },
          },
        });
      } catch (err) {
        const cur = get().tasks[taskId];
        if (cur === undefined) set(putAny(get(), base));
        toast(`Couldn't archive “${base.title}”. ${describeError(err)}`, { tone: 'error' });
      }
    },

    async restoreTask(taskId, version) {
      try {
        const r = await sendPatch(taskId, version, { archived: false }, newId());
        set(putAny(get(), r.task));
        return { ok: true };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },

    // ----- lists -----

    async createList(name) {
      try {
        const r = await api<{ list: List }>(`/boards/${get().boardId}/lists`, { method: 'POST', body: { name }, mutationId: newId() });
        set({ lists: putList(get(), r.list).lists });
        return { ok: true };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },

    async renameList(listId, name) {
      const before = get().lists[listId];
      if (!before) return { ok: false, message: 'That list no longer exists.' };
      set({ lists: { ...get().lists, [listId]: { ...before, name } } });
      try {
        const r = await api<{ list: List }>(`/lists/${listId}`, { method: 'PATCH', body: { name }, mutationId: newId() });
        set({ lists: putList(get(), r.list).lists });
        return { ok: true };
      } catch (err) {
        set({ lists: { ...get().lists, [listId]: before } });
        return { ok: false, message: describeError(err) };
      }
    },

    async moveList(listId, afterId) {
      const s = get();
      const before = s.lists[listId];
      if (!before) return;
      const position = listPositionAfter(s, listId, afterId);
      set({ lists: { ...s.lists, [listId]: { ...before, position } } });
      try {
        const r = await api<{ list: List }>(`/lists/${listId}`, { method: 'PATCH', body: { afterId }, mutationId: newId() });
        set({ lists: putList(get(), r.list).lists });
      } catch (err) {
        set({ lists: { ...get().lists, [listId]: before } });
        toast(`Couldn't move that list. ${describeError(err)}`, { tone: 'error' });
      }
    },

    async archiveList(listId) {
      const before = get().lists[listId];
      if (!before) return;
      const next = { ...get().lists };
      delete next[listId];
      set({ lists: next });
      try {
        const r = await api<{ list: List }>(`/lists/${listId}`, { method: 'PATCH', body: { archived: true }, mutationId: newId() });
        set({ lists: putList(get(), r.list).lists });
        toast(`Archived the list “${before.name}”. Its tasks are kept in the archive.`, {
          ttlMs: 8000,
          action: {
            label: 'Undo',
            run: async () => {
              const out = await get().restoreList(listId);
              if (!out.ok) toast(out.message, { tone: 'error' });
            },
          },
        });
      } catch (err) {
        set({ lists: { ...get().lists, [listId]: before } });
        toast(`Couldn't archive “${before.name}”. ${describeError(err)}`, { tone: 'error' });
      }
    },

    async restoreList(listId) {
      try {
        const r = await api<{ list: List }>(`/lists/${listId}`, { method: 'PATCH', body: { archived: false }, mutationId: newId() });
        set({ lists: putList(get(), r.list).lists });
        return { ok: true };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },

    // ----- board -----

    async renameBoard(name) {
      const b = get().board;
      if (!b) return { ok: false, message: 'Board not loaded.' };
      set({ board: { ...b, name } });
      try {
        const r = await api<{ board: BoardSummary }>(`/boards/${b.id}`, { method: 'PATCH', body: { name }, mutationId: newId() });
        set({ board: r.board });
        return { ok: true };
      } catch (err) {
        set({ board: b });
        return { ok: false, message: describeError(err) };
      }
    },

    async setBoardArchived(archived) {
      const b = get().board;
      if (!b) return { ok: false, message: 'Board not loaded.' };
      try {
        const r = await api<{ board: BoardSummary }>(`/boards/${b.id}`, { method: 'PATCH', body: { archived }, mutationId: newId() });
        set({ board: r.board });
        return { ok: true };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },

    // ----- details, comments -----

    async loadDetail(taskId) {
      try {
        const r = await api<{ task: Task; comments: Comment[]; activity: Activity[] }>(`/tasks/${taskId}`);
        const s = get();
        set({
          detail: { ...s.detail, [taskId]: { task: r.task, comments: r.comments, activity: r.activity, loaded: true, error: null } },
        });
        if (!r.task.archived) set(putAny(get(), r.task));
      } catch (err) {
        const s = get();
        const prev = s.detail[taskId];
        set({
          detail: {
            ...s.detail,
            [taskId]: { task: prev?.task ?? null, comments: prev?.comments ?? [], activity: prev?.activity ?? [], loaded: prev?.loaded ?? false, error: describeError(err) },
          },
        });
      }
    },

    async addComment(taskId, body) {
      const s = get();
      const d = s.detail[taskId];
      if (!d) return { ok: false, message: 'Open the task first.' };
      const tmpId = `tmp-${newId()}`;
      const temp: Comment = { id: tmpId, taskId, userId: s.userId ?? '', body, createdAt: new Date().toISOString() };
      set({ detail: { ...s.detail, [taskId]: { ...d, comments: [...d.comments, temp] } } });
      try {
        const r = await api<{ comment: Comment }>(`/tasks/${taskId}/comments`, { method: 'POST', body: { body }, mutationId: newId() });
        const cur = get().detail[taskId];
        if (cur) {
          const replaced = cur.comments.map((c) => (c.id === tmpId ? r.comment : c));
          const dedup = replaced.filter((c, i) => replaced.findIndex((x) => x.id === c.id) === i);
          set({ detail: { ...get().detail, [taskId]: { ...cur, comments: dedup } } });
        }
        return { ok: true };
      } catch (err) {
        const cur = get().detail[taskId];
        if (cur) set({ detail: { ...get().detail, [taskId]: { ...cur, comments: cur.comments.filter((c) => c.id !== tmpId) } } });
        return { ok: false, message: describeError(err) };
      }
    },

    async deleteComment(taskId, commentId) {
      const s = get();
      const d = s.detail[taskId];
      if (!d) return;
      const before = d.comments;
      set({ detail: { ...s.detail, [taskId]: { ...d, comments: before.filter((c) => c.id !== commentId) } } });
      try {
        await api(`/comments/${commentId}`, { method: 'DELETE', mutationId: newId() });
      } catch (err) {
        const cur = get().detail[taskId];
        if (cur) set({ detail: { ...get().detail, [taskId]: { ...cur, comments: before } } });
        toast(`Couldn't delete that comment. ${describeError(err)}`, { tone: 'error' });
      }
    },
  };
});

export function useBoard<T>(selector: (s: BoardStore) => T): T {
  return boardStore(selector);
}

