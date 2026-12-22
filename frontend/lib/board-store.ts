'use client';

import { create } from 'zustand';
import { api, ApiError, create as createNew, describeError, idForNew } from './api';
import { tr } from './i18n/active';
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
  versionOf,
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
  /** The HTTP status behind `error`: 404 for a task that is gone or not for this person. */
  errorStatus?: number;
};

export type SaveResult =
  | { kind: 'saved'; task: Task }
  | { kind: 'conflict'; current: Task; changed: string[] }
  | { kind: 'error'; message: string };

/** Text that isn't saved yet. `seen` is the task version from when the typing began. */
export type Draft = { text: string; seen: number };
export type TextField = 'title' | 'description';

export type Outcome = { ok: true } | { ok: false; message: string };

/** Where a task was before a move: the list and its neighbours there. */
export type MovedFrom = { listId: string; afterId: string | null; beforeId: string | null };

type BoardStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'error';

export type BoardStore = BoardState & {
  status: BoardStatus;
  loadError: string | null;
  /** True only when the socket is connected, joined and caught up. */
  live: boolean;
  userId: string | null;
  detail: Record<string, Detail>;
  /** Task id -> typed text. It stays here, also with the task closed, until it is saved or thrown away. */
  drafts: Record<string, Partial<Record<TextField, Draft>>>;

  open: (boardId: string, userId: string) => Promise<void>;
  close: () => void;
  /** Forget everything, for the next person on this tab. */
  reset: () => void;
  reload: () => Promise<void>;
  /** Fetches what is new and keeps the board on the screen. For when live updates can't come by themselves. */
  refresh: () => Promise<void>;

  /**
   * Moves a task, and offers to undo it when it changed lists, or always with `say: 'always'`.
   * Resolves with false when the task could not be moved.
   */
  moveTask: (taskId: string, listId: string, afterId: string | null, say?: 'always') => Promise<boolean>;
  /** Tasks that somebody else has just changed, for the short mark on their slips. */
  marks: Record<string, true>;
  setListFinished: (listId: string, finished: boolean) => Promise<void>;
  createTask: (listId: string, title: string) => Promise<Outcome>;
  /** `seen` is the task version from when the person began to type; without it, the version on the screen now. */
  saveTask: (taskId: string, patch: Partial<Task>, seen?: number) => Promise<SaveResult>;
  setDraft: (taskId: string, field: TextField, draft: Draft | null) => void;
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
  /** A comment as the server has it now, from anywhere. Only a higher version takes the place of a known one. */
  takeComment: (comment: Comment) => void;
};

/** A change that is on the screen but not confirmed by the server. */
type Pending = {
  mutationId: string;
  change: (s: BoardState) => BoardState;
  /** Its event has arrived, so it is saved, whatever happens to the answer. */
  saved: boolean;
};

const withTask = (id: string, patch: Partial<Task>) => (s: BoardState): BoardState =>
  s.tasks[id] ? { ...s, tasks: { ...s.tasks, [id]: { ...s.tasks[id], ...patch } } } : s;
const withList = (id: string, patch: Partial<List>) => (s: BoardState): BoardState =>
  s.lists[id] ? { ...s, lists: { ...s.lists, [id]: { ...s.lists[id], ...patch } } } : s;

export const boardStore = create<BoardStore>((set, get) => {
  // The screen shows `base`, the board as the server last told it, with the pending changes on top.
  // A change that fails is taken off again, and what is left is the server's copy.
  let base = emptyBoard('');
  let pending: Pending[] = [];
  let queue: BoardEvent[] = [];
  /** The board that is being caught up, if any. Another board never waits for it. */
  let syncing: string | null = null;
  /** Whether somebody is looking at the board. After leaving, a reconnect must not join it again. */
  let shown = false;
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  let inOrder = createInOrder();
  let detailTimers: Record<string, ReturnType<typeof setTimeout>> = {};
  let markTimers: Record<string, ReturnType<typeof setTimeout>> = {};
  /** The read of a task's details that is running. News about the task makes its answer worthless. */
  let reading: Record<string, symbol> = {};
  /** Goes up with every reset, so that what another person started stays silent. */
  let person = 0;

  // Lists and boards have no version. Their answers count only if no event or snapshot told us about them since the request.
  let snapshots = 0;
  let heard: Record<string, number> = {};
  const newsOf = (id: string) => `${snapshots}:${heard[id] ?? 0}`;

  function show() {
    const s = pending.reduce((state, p) => p.change(state), base);
    set({ seq: s.seq, board: s.board, lists: s.lists, tasks: s.tasks, gone: s.gone });
  }

  function startFrom(state: BoardState) {
    base = state;
    snapshots += 1;
    heard = {};
  }

  /**
   * Shows a change at once, sends it, and lets `take` put the answer into `base`.
   * Resolves with undefined when the answer got lost but the event says that the change was saved.
   */
  async function change<T>(p: Omit<Pending, 'saved'>, send: () => Promise<T>, take: (answer: T) => void): Promise<T | undefined> {
    const mine: Pending = { ...p, saved: false };
    const asked = person;
    pending = [...pending, mine];
    show();
    try {
      const answer = await send();
      if (asked === person) take(answer);
      return answer;
    } catch (err) {
      if (mine.saved) return undefined;
      throw err;
    } finally {
      pending = pending.filter((x) => x !== mine);
      show();
    }
  }

  /** A task from an answer. Events are never older than what they replace; answers can be. */
  function learn(task: Task) {
    if (versionOf(base, task.id) < task.version) base = putTask(base, task);
    putInDetail(task);
  }

  function putInDetail(task: Task) {
    const { detail } = get();
    const d = detail[task.id];
    if (d && (!d.task || d.task.version <= task.version)) set({ detail: { ...detail, [task.id]: { ...d, task } } });
  }

  function learnList(list: List, news: string) {
    if (newsOf(list.id) === news) base = putList(base, list);
  }

  function learnBoard(board: BoardSummary, news: string) {
    if (base.boardId === board.id && newsOf(board.id) === news) base = { ...base, board };
  }

  /** Applies events in sequence and returns those behind a gap. */
  function applyNow(events: BoardEvent[]): BoardEvent[] {
    const before = base.seq;
    const { state, rest } = applyEvents(base, events);
    base = state;
    const known = events.filter((e) => e.seq <= base.seq);
    for (const e of known) {
      for (const p of pending) if (p.mutationId === e.mutationId) p.saved = true;
      if (e.type === 'list') heard[e.list.id] = e.seq;
      if (e.type === 'board') heard[e.board.id] = e.seq;
    }
    pending = pending.filter((p) => !p.saved);
    show();
    for (const e of known) if (e.seq > before) sideEffects(e);
    return rest;
  }

  /** Apply queued live events in sequence. A gap hands the rest to a catch-up request. */
  function drain() {
    const s = get();
    if (syncing === s.boardId || s.status !== 'ready' || queue.length === 0) return;
    const batch = queue;
    queue = [];
    const rest = applyNow(batch.filter((e) => e.boardId === s.boardId));
    if (rest.length) {
      queue = [...rest, ...queue];
      void catchUp();
    }
  }

  /** Marks a task for as long as `--dur-mark` says. Somebody else changed it. */
  function mark(taskId: string) {
    clearTimeout(markTimers[taskId]);
    set({ marks: { ...get().marks, [taskId]: true } });
    markTimers[taskId] = setTimeout(() => {
      delete markTimers[taskId];
      set({ marks: omit(get().marks, taskId) });
    }, 900);
  }

  function sideEffects(e: BoardEvent) {
    if (e.type !== 'task' && e.type !== 'comment' && e.type !== 'comment-removed') return;
    const taskId = e.type === 'task' ? e.task.id : e.type === 'comment' ? e.comment.taskId : e.taskId;
    if (e.userId !== get().userId) mark(taskId);
    if (e.type === 'task') putInDetail(e.task);
    const d = get().detail[taskId];
    if (reading[taskId] || (d && e.type === 'task')) {
      delete reading[taskId];
      scheduleDetailRefresh(taskId);
    }
    if (!d?.loaded || e.type === 'task') return;
    if (e.type === 'comment-removed') return setComments(taskId, d.comments.filter((c) => c.id !== e.id));
    if (d.comments.some((c) => c.id === e.comment.id)) return get().takeComment(e.comment);
    // The text of an older version is taken out of stored events. A comment is never empty.
    if (!e.comment.body) return;
    // My own comment may arrive before its POST answers: take the place of the optimistic copy instead of showing both.
    const mine = d.comments.findIndex((c) => c.id.startsWith('tmp-') && c.userId === e.comment.userId && c.body === e.comment.body);
    setComments(taskId, mine >= 0 ? d.comments.map((c, i) => (i === mine ? e.comment : c)) : [...d.comments, e.comment]);
  }

  function setComments(taskId: string, comments: Comment[]) {
    const { detail } = get();
    if (detail[taskId]) set({ detail: { ...detail, [taskId]: { ...detail[taskId], comments } } });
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

  /** The board is gone, or this person may not see it any more. */
  function lose(boardId: string) {
    pending = [];
    queue = [];
    startFrom(emptyBoard(boardId));
    set({ ...base, status: 'missing', live: false, detail: {} });
  }

  /** Get back in step after a gap, a reconnect, or a join that reports a newer sequence number. */
  async function catchUp() {
    const { boardId } = get();
    if (syncing === boardId) return;
    syncing = boardId;
    const mine = person;
    const finished = () => {
      if (syncing === boardId) syncing = null;
    };
    try {
      const r = await api<{ seq: number; events: BoardEvent[] } | BoardSnapshot>(`/boards/${boardId}`, { query: { since: base.seq } });
      if (mine !== person || get().boardId !== boardId) return finished();
      if ('events' in r) {
        applyNow(r.events);
      } else {
        startFrom(fromSnapshot(r, boardId));
        show();
        // The snapshot doesn't say what happened to the task that is open, so read it again.
        for (const taskId of Object.keys(get().detail)) scheduleDetailRefresh(taskId);
      }
    } catch (err) {
      finished();
      if (mine !== person || get().boardId !== boardId) return;
      if (err instanceof ApiError && err.status === 404) return lose(boardId);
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
    clearTimeout(joinTimer);
    const wanted = () => shown && get().boardId === boardId;
    if (!wanted()) return;
    const ack = await realtime.join(boardId);
    if (!wanted()) return;
    if (ack.ok) {
      set({ live: true });
      if (ack.seq > base.seq) await catchUp();
      else drain();
    } else if (ack.code === 'NOT_FOUND') {
      lose(boardId);
    } else {
      set({ live: false });
      // Without a connection the next one brings us back here. With one, the server just couldn't answer.
      clearTimeout(joinTimer);
      if (ack.code !== 'OFFLINE') joinTimer = setTimeout(() => void joinAndCatchUp(boardId), 2000);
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

  /** Puts a task where `listId` and `afterId` say. Answers with where it was, as the server saw it. */
  async function move(taskId: string, listId: string, afterId: string | null): Promise<{ task: Task | undefined; from: MovedFrom }> {
    const s = get();
    const before = s.tasks[taskId]!;
    // Only used when the answer gets lost: the server's `from` knows better, with what others did in between.
    const here = tasksInList(s, before.listId);
    const at = here.findIndex((t) => t.id === taskId);
    const local: MovedFrom = { listId: before.listId, afterId: predecessorId(s, taskId), beforeId: here[at + 1]?.id ?? null };
    const mutationId = newId();
    const answer = await change(
      { mutationId, change: withTask(taskId, { listId, position: positionAfter(s, listId, taskId, afterId) }) },
      () =>
        inOrder.run(taskId, async () => {
          const seen = inOrder.versionFor(taskId, before.version);
          const r = await api<{ task: Task; from?: MovedFrom }>(`/tasks/${taskId}/move`, { method: 'POST', body: { listId, afterId }, mutationId });
          inOrder.saved(taskId, seen, r.task.version);
          return r;
        }),
      (r) => learn(r.task),
    );
    return { task: answer?.task, from: answer?.from ?? local };
  }

  /** Takes a move back, if the task is still where that move put it. Says what happened either way. */
  async function undoMove(boardId: string, title: string, from: MovedFrom, landed: Pick<Task, 'id' | 'listId' | 'position'>) {
    const s = get();
    const refused = (key: 'toast.undoGone' | 'toast.undoMoved' | 'toast.undoListGone') => void toast(tr(key, { title }), { tone: 'error', ttlMs: 7000 });
    if (s.boardId !== boardId) return refused('toast.undoGone');
    const task = s.tasks[landed.id];
    if (!task) return refused('toast.undoGone');
    if (task.listId !== landed.listId || task.position !== landed.position) return refused('toast.undoMoved');
    if (!s.lists[from.listId]) return refused('toast.undoListGone');

    // The task that stood before it may be gone by now: then before the one that stood after it, else at the end.
    const there = tasksInList(s, from.listId).filter((t) => t.id !== task.id);
    let after = from.afterId;
    if (after && !there.some((t) => t.id === after)) {
      const next = there.findIndex((t) => t.id === from.beforeId);
      after = next >= 0 ? (there[next - 1]?.id ?? null) : (there.at(-1)?.id ?? null);
    }
    const mine = person;
    try {
      await move(task.id, from.listId, after);
      if (mine === person) toast(tr('toast.undone', { title }));
    } catch (err) {
      if (mine === person) toast(tr('toast.undoFailed', { title, reason: describeError(err) }), { tone: 'error' });
    }
  }

  const nothing = { status: 'idle' as BoardStatus, loadError: null, live: false, userId: null, detail: {}, drafts: {}, marks: {} };

  return {
    ...base,
    ...nothing,

    async open(boardId, userId) {
      shown = true;
      const s = get();
      if (s.boardId === boardId && s.userId === userId && s.status === 'ready') {
        void joinAndCatchUp(boardId);
        return;
      }
      if (s.boardId && s.boardId !== boardId) realtime.leave(s.boardId);
      queue = [];
      pending = [];
      startFrom(emptyBoard(boardId));
      set({ ...base, userId, detail: {}, marks: {} });
      await get().reload();
    },

    close() {
      shown = false;
      clearTimeout(joinTimer);
      const id = get().boardId;
      if (id) realtime.leave(id);
      set({ live: false, presence: [] });
    },

    refresh: () => (get().status === 'ready' ? catchUp() : get().reload()),

    reset() {
      get().close();
      person += 1;
      Object.values(detailTimers).forEach(clearTimeout);
      detailTimers = {};
      Object.values(markTimers).forEach(clearTimeout);
      markTimers = {};
      reading = {};
      queue = [];
      pending = [];
      syncing = null;
      inOrder = createInOrder();
      startFrom(emptyBoard(''));
      set({ ...base, ...nothing });
    },

    async reload() {
      const { boardId, userId } = get();
      if (!boardId) return;
      const stale = () => get().boardId !== boardId || get().userId !== userId;
      set({ status: 'loading', loadError: null, live: false });
      try {
        const snap = await api<BoardSnapshot>(`/boards/${boardId}`);
        if (stale()) return;
        startFrom(fromSnapshot(snap, boardId));
        show();
        set({ status: 'ready' });
        drain();
        void joinAndCatchUp(boardId);
      } catch (err) {
        if (stale()) return;
        if (err instanceof ApiError && err.code === 'NOT_FOUND') lose(boardId);
        else set({ status: 'error', loadError: describeError(err) });
      }
    },

    // ----- tasks -----

    async moveTask(taskId, listId, afterId, say) {
      const s = get();
      const before = s.tasks[taskId];
      if (!before) return false;
      const { boardId } = s;
      const mine = person;
      try {
        const r = await move(taskId, listId, afterId);
        // Moving inside a list by hand is easy to put right; a wrong list is easy to miss.
        if (mine === person && (say === 'always' || listId !== before.listId)) {
          // Where the server put it; without its answer, where the screen has it.
          const landed = r.task ?? get().tasks[taskId] ?? before;
          toast(tr('toast.moved', { title: before.title, list: s.lists[listId]?.name ?? tr('toast.anotherList') }), {
            ttlMs: 8000,
            action: { label: tr('common.undo'), run: () => undoMove(boardId, before.title, r.from, landed) },
          });
        }
        return true;
      } catch (err) {
        if (mine === person) toast(tr('toast.moveFailed', { title: before.title, reason: describeError(err) }), { tone: 'error' });
        return false;
      }
    },

    async setListFinished(listId, finished) {
      if (!get().lists[listId]) return;
      const mine = person;
      // Only one list of a board has the mark, so giving it to one takes it from the other.
      const out = await patchList(listId, { finished }, (s) => ({
        ...s,
        lists: Object.fromEntries(Object.entries(s.lists).map(([id, l]) => [id, id === listId ? { ...l, finished } : finished && l.finished ? { ...l, finished: false } : l])),
      }));
      if (!out.ok && mine === person) toast(tr('toast.finishedFailed', { reason: out.message }), { tone: 'error' });
    },

    async createTask(listId, title) {
      const s = get();
      const id = `tmp-${newId()}`;
      const siblings = tasksInList(s, listId);
      const position = positionAfter(s, listId, id, siblings.at(-1)?.id ?? null);
      const now = new Date().toISOString();
      const temp: Task = {
        id, number: 0, boardId: s.boardId, listId, position, version: 0, title, description: '',
        priority: 'none', dueOn: null, assigneeIds: [], labelIds: [], checklist: [], commentCount: 0,
        archived: false, createdBy: s.userId ?? '', createdAt: now, updatedAt: now,
      };
      const path = `/lists/${listId}/tasks`;
      const mutationId = idForNew(path, { title });
      try {
        await change(
          { mutationId, change: (b) => ({ ...b, tasks: { ...b.tasks, [id]: temp } }) },
          () => createNew<{ task: Task }>(path, { title }, mutationId),
          (r) => learn(r.task),
        );
        return { ok: true };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },

    async saveTask(taskId, patch, seen) {
      const before = get().tasks[taskId] ?? get().detail[taskId]?.task;
      if (!before) return { kind: 'error', message: tr('toast.taskGone') };
      const mutationId = newId();
      const now = () => base.tasks[taskId] ?? get().detail[taskId]?.task ?? before;
      try {
        const r = await change(
          { mutationId, change: withTask(taskId, patch) },
          () => sendPatch(taskId, seen ?? before.version, patch, mutationId),
          (answer) => learn(answer.task),
        );
        return { kind: 'saved', task: r?.task ?? now() };
      } catch (err) {
        if (err instanceof ApiError && err.code === 'TASK_STALE' && err.current) {
          const current = err.current as Task;
          learn(current);
          show();
          return { kind: 'conflict', current, changed: changedFields({ ...current, ...patch }, current) };
        }
        return { kind: 'error', message: describeError(err) };
      }
    },

    setDraft(taskId, field, draft) {
      const all = get().drafts;
      const mine = { ...all[taskId] };
      if (draft) mine[field] = draft;
      else delete mine[field];
      set({ drafts: Object.keys(mine).length ? { ...all, [taskId]: mine } : omit(all, taskId) });
    },

    async archiveTask(taskId) {
      const before = get().tasks[taskId];
      if (!before) return;
      const mine = person;
      const mutationId = newId();
      try {
        await change(
          { mutationId, change: (s) => ({ ...s, tasks: omit(s.tasks, taskId) }) },
          () => sendPatch(taskId, before.version, { archived: true }, mutationId),
          (r) => learn(r.task),
        );
        if (mine !== person) return;
        toast(tr('toast.archived', { title: before.title }), {
          ttlMs: 8000,
          action: {
            label: tr('common.undo'),
            run: async () => {
              const out = await get().restoreTask(taskId, versionOf(base, taskId));
              if (out.ok) toast(tr('toast.restored', { title: before.title }));
              else toast(out.message, { tone: 'error' });
            },
          },
        });
      } catch (err) {
        if (mine === person) toast(tr('toast.archiveFailed', { title: before.title, reason: describeError(err) }), { tone: 'error' });
      }
    },

    async restoreTask(taskId, version) {
      try {
        const r = await sendPatch(taskId, version, { archived: false }, newId());
        learn(r.task);
        show();
        return { ok: true };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },

    // ----- lists -----

    async createList(name) {
      const news = newsOf('');
      try {
        const r = await createNew<{ list: List }>(`/boards/${get().boardId}/lists`, { name });
        learnList(r.list, news);
        show();
        return { ok: true };
      } catch (err) {
        return { ok: false, message: describeError(err) };
      }
    },

    async renameList(listId, name) {
      const before = get().lists[listId];
      if (!before) return { ok: false, message: tr('toast.listGone') };
      if (before.name === name) return { ok: true };
      return patchList(listId, { name }, withList(listId, { name }));
    },

    async moveList(listId, afterId) {
      const s = get();
      if (!s.lists[listId]) return;
      const mine = person;
      const out = await patchList(listId, { afterId }, withList(listId, { position: listPositionAfter(s, listId, afterId) }));
      if (!out.ok && mine === person) toast(tr('toast.listMoveFailed', { reason: out.message }), { tone: 'error' });
    },

    async archiveList(listId) {
      const before = get().lists[listId];
      if (!before) return;
      const mine = person;
      const out = await patchList(listId, { archived: true }, (s) => ({ ...s, lists: omit(s.lists, listId) }));
      if (mine !== person) return;
      if (!out.ok) {
        toast(tr('toast.archiveFailed', { title: before.name, reason: out.message }), { tone: 'error' });
        return;
      }
      toast(tr('toast.listArchived', { name: before.name }), {
        ttlMs: 8000,
        action: {
          label: tr('common.undo'),
          run: async () => {
            const undone = await get().restoreList(listId);
            if (!undone.ok) toast(undone.message, { tone: 'error' });
          },
        },
      });
    },

    restoreList: (listId) => patchList(listId, { archived: false }),

    // ----- board -----

    async renameBoard(name) {
      if (get().board?.name === name) return { ok: true };
      return patchBoard({ name }, (s) => (s.board ? { ...s, board: { ...s.board, name } } : s));
    },

    setBoardArchived: (archived) => patchBoard({ archived }),

    // ----- details, comments -----

    async loadDetail(taskId) {
      const mine = (reading[taskId] = Symbol());
      try {
        const r = await api<{ task: Task; comments: Comment[]; activity: Activity[] }>(`/tasks/${taskId}`);
        if (reading[taskId] !== mine) return;
        const prev = get().detail[taskId];
        const task = prev?.task && prev.task.version > r.task.version ? prev.task : r.task;
        const sending = (prev?.comments ?? []).filter((c) => c.id.startsWith('tmp-') && !r.comments.some((x) => x.userId === c.userId && x.body === c.body));
        // A read that started before an edit was saved must not bring the old text back.
        const comments = r.comments.map((c) => {
          const had = prev?.comments.find((x) => x.id === c.id);
          return had && (had.version ?? 1) > (c.version ?? 1) ? had : c;
        });
        set({
          detail: { ...get().detail, [taskId]: { task, comments: [...comments, ...sending], activity: r.activity, loaded: true, error: null } },
        });
        learn(r.task);
        show();
      } catch (err) {
        if (reading[taskId] !== mine) return;
        const prev = get().detail[taskId];
        set({
          detail: {
            ...get().detail,
            [taskId]: { task: prev?.task ?? null, comments: prev?.comments ?? [], activity: prev?.activity ?? [], loaded: prev?.loaded ?? false, error: describeError(err), errorStatus: err instanceof ApiError ? err.status : 0 },
          },
        });
      }
      delete reading[taskId];
    },

    async addComment(taskId, body) {
      const s = get();
      const d = s.detail[taskId];
      if (!d) return { ok: false, message: tr('toast.openFirst') };
      const temp: Comment = { id: `tmp-${newId()}`, taskId, userId: s.userId ?? '', body, createdAt: new Date().toISOString() };
      const now = () => get().detail[taskId]?.comments ?? [];
      setComments(taskId, [...d.comments, temp]);
      try {
        const r = await createNew<{ comment: Comment }>(`/tasks/${taskId}/comments`, { body });
        const replaced = now().map((c) => (c.id === temp.id ? r.comment : c));
        setComments(taskId, replaced.filter((c, i) => replaced.findIndex((x) => x.id === c.id) === i));
        return { ok: true };
      } catch (err) {
        setComments(taskId, now().filter((c) => c.id !== temp.id));
        return { ok: false, message: describeError(err) };
      }
    },

    takeComment(comment) {
      const had = get().detail[comment.taskId]?.comments;
      const old = had?.find((c) => c.id === comment.id);
      if (!had || !old || !comment.body || (comment.version ?? 1) <= (old.version ?? 1)) return;
      setComments(comment.taskId, had.map((c) => (c === old ? comment : c)));
    },

    async deleteComment(taskId, commentId) {
      const removed = get().detail[taskId]?.comments.find((c) => c.id === commentId);
      if (!removed) return;
      const mine = person;
      const others = () => (get().detail[taskId]?.comments ?? []).filter((c) => c.id !== commentId);
      setComments(taskId, others());
      try {
        await api(`/comments/${commentId}`, { method: 'DELETE', mutationId: newId() });
      } catch (err) {
        if (mine !== person || (err instanceof ApiError && err.status === 404)) return; // somebody else was faster
        setComments(taskId, [...others(), removed].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)));
        toast(tr('toast.commentDeleteFailed', { reason: describeError(err) }), { tone: 'error' });
      }
    },
  };

  async function patchList(listId: string, body: object, overlay: Pending['change'] = (s) => s): Promise<Outcome> {
    const news = newsOf(listId);
    const mutationId = newId();
    try {
      await change(
        { mutationId, change: overlay },
        () => api<{ list: List }>(`/lists/${listId}`, { method: 'PATCH', body, mutationId }),
        (r) => learnList(r.list, news),
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, message: describeError(err) };
    }
  }

  async function patchBoard(body: object, overlay: Pending['change'] = (s) => s): Promise<Outcome> {
    const { boardId, board } = get();
    if (!board) return { ok: false, message: tr('board.notLoaded') };
    const news = newsOf(boardId);
    const mutationId = newId();
    try {
      await change(
        { mutationId, change: overlay },
        () => api<{ board: BoardSummary }>(`/boards/${boardId}`, { method: 'PATCH', body, mutationId }),
        (r) => learnBoard(r.board, news),
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, message: describeError(err) };
    }
  }
});

export function useBoard<T>(selector: (s: BoardStore) => T): T {
  return boardStore(selector);
}
