// Pure board state: snapshot, live events, ordering and conflict helpers. No React, no network.
// Imports here are type-only so the unit tests can run this file directly with Node.
import { generateKeyBetween } from 'fractional-indexing';
import type { BoardEvent, BoardSnapshot, BoardSummary, CheckItem, List, Task } from './types';

export type BoardState = {
  boardId: string;
  /** Last event sequence number applied. Events are applied only in order, seq + 1 at a time. */
  seq: number;
  board: BoardSummary | null;
  lists: Record<string, List>;
  tasks: Record<string, Task>;
  /** Archived tasks and the version that archived them, so that an older copy can't bring one back. */
  gone: Record<string, number>;
  presence: string[];
};

/** A copy of the record without one key. Avoids unused destructured variables. */
export function omit<T>(rec: Record<string, T>, key: string): Record<string, T> {
  const out = { ...rec };
  delete out[key];
  return out;
}

export function emptyBoard(boardId: string): BoardState {
  return { boardId, seq: 0, board: null, lists: {}, tasks: {}, gone: {}, presence: [] };
}

export function fromSnapshot(snap: BoardSnapshot, boardId: string): BoardState {
  const lists: Record<string, List> = {};
  for (const l of snap.lists) if (!l.archived) lists[l.id] = l;
  const tasks: Record<string, Task> = {};
  for (const t of snap.tasks) if (!t.archived) tasks[t.id] = t;
  return { boardId, seq: snap.seq, board: snap.board, lists, tasks, gone: {}, presence: [] };
}

/** Plain < on strings: never localeCompare, positions are ASCII keys. */
export function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareTasks(a: Task, b: Task): number {
  return compareKeys(a.position, b.position) || compareKeys(a.id, b.id);
}

export function listsInOrder(state: BoardState): List[] {
  return Object.values(state.lists).sort((a, b) => compareKeys(a.position, b.position) || compareKeys(a.id, b.id));
}

export function tasksInList(state: BoardState, listId: string): Task[] {
  return Object.values(state.tasks).filter((t) => t.listId === listId).sort(compareTasks);
}

/**
 * Put a task into state if it is at least as new as what we hold. Archived tasks leave the board.
 * Versions only go up, so an old echo can never overwrite a newer answer.
 */
export function putTask(state: BoardState, task: Task): BoardState {
  if (task.boardId !== state.boardId) return state;
  if (versionOf(state, task.id) > task.version) return state;
  if (task.archived) return { ...state, tasks: omit(state.tasks, task.id), gone: { ...state.gone, [task.id]: task.version } };
  return { ...state, tasks: { ...state.tasks, [task.id]: task }, gone: omit(state.gone, task.id) };
}

/** The newest version of a task we know of, on the board or archived. 0 when we never saw it. */
export function versionOf(state: BoardState, taskId: string): number {
  return state.tasks[taskId]?.version ?? state.gone[taskId] ?? 0;
}

export function putList(state: BoardState, list: List): BoardState {
  if (list.boardId !== state.boardId) return state;
  if (list.archived) {
    if (!(list.id in state.lists)) return state;
    return { ...state, lists: omit(state.lists, list.id) };
  }
  return { ...state, lists: { ...state.lists, [list.id]: list } };
}

/** The server sends the number, so an event that arrives after a fresh read can't count a comment twice. */
function setCommentCount(state: BoardState, taskId: string, commentCount: number): BoardState {
  const t = state.tasks[taskId];
  return t ? { ...state, tasks: { ...state.tasks, [taskId]: { ...t, commentCount } } } : state;
}

/** Apply one event. The caller has already checked the sequence number. */
export function applyEvent(state: BoardState, event: BoardEvent): BoardState {
  switch (event.type) {
    case 'task':
      return putTask(state, event.task);
    case 'list':
      return putList(state, event.list);
    case 'board':
      return state.board && state.board.id === event.board.id ? { ...state, board: event.board } : state;
    case 'comment':
      return setCommentCount(state, event.comment.taskId, event.commentCount);
    case 'comment-removed':
      return setCommentCount(state, event.taskId, event.commentCount);
  }
}

export type ApplyResult = { state: BoardState; gap: boolean; rest: BoardEvent[] };

/**
 * Apply events in sequence order. Events at or below state.seq are duplicates and are dropped.
 * The first event that skips a number stops the run: it and everything after it come back in `rest`,
 * and the caller fetches the missing range with ?since= before trying again.
 */
export function applyEvents(state: BoardState, events: BoardEvent[]): ApplyResult {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  let s = state;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i]!;
    if (e.seq <= s.seq) continue;
    if (e.seq !== s.seq + 1) return { state: s, gap: true, rest: sorted.slice(i) };
    s = { ...applyEvent(s, e), seq: e.seq };
  }
  return { state: s, gap: false, rest: [] };
}

/** Position for a task dropped after `afterId` (null = top) in `listId`, ignoring the moving task itself. */
export function positionAfter(state: BoardState, listId: string, movingId: string, afterId: string | null): string {
  const siblings = tasksInList(state, listId).filter((t) => t.id !== movingId);
  if (afterId === null) {
    return generateKeyBetween(null, siblings[0]?.position ?? null);
  }
  const idx = siblings.findIndex((t) => t.id === afterId);
  if (idx === -1) {
    return generateKeyBetween(siblings[siblings.length - 1]?.position ?? null, null);
  }
  return generateKeyBetween(siblings[idx]!.position, siblings[idx + 1]?.position ?? null);
}

/** Position for a list dropped after `afterId`. Lists use the same key scheme as tasks. */
export function listPositionAfter(state: BoardState, movingId: string, afterId: string | null): string {
  const siblings = listsInOrder(state).filter((l) => l.id !== movingId);
  if (afterId === null) return generateKeyBetween(null, siblings[0]?.position ?? null);
  const idx = siblings.findIndex((l) => l.id === afterId);
  if (idx === -1) return generateKeyBetween(siblings[siblings.length - 1]?.position ?? null, null);
  return generateKeyBetween(siblings[idx]!.position, siblings[idx + 1]?.position ?? null);
}

/** The visible task just before `taskId` in its list, in the order the user sees. Null at the top. */
export function predecessorId(state: BoardState, taskId: string): string | null {
  const t = state.tasks[taskId];
  if (!t) return null;
  const list = tasksInList(state, t.listId);
  const i = list.findIndex((x) => x.id === taskId);
  return i > 0 ? list[i - 1]!.id : null;
}

export const EDITABLE_FIELDS = [
  'title',
  'description',
  'priority',
  'dueOn',
  'assigneeIds',
  'labelIds',
  'checklist',
  'archived',
  'listId',
] as const;

export type EditableField = (typeof EDITABLE_FIELDS)[number];

const FIELD_NAMES: Record<EditableField, string> = {
  title: 'title',
  description: 'description',
  priority: 'priority',
  dueOn: 'due date',
  assigneeIds: 'people',
  labelIds: 'labels',
  checklist: 'checklist',
  archived: 'archive status',
  listId: 'list',
};

/** Which user-visible fields differ between two versions of a task. Used to explain a 409. */
export function changedFields(before: Task, after: Task): string[] {
  const out: string[] = [];
  for (const f of EDITABLE_FIELDS) {
    if (JSON.stringify(before[f]) !== JSON.stringify(after[f])) out.push(FIELD_NAMES[f]);
  }
  return out;
}

/**
 * One person's checklist change on top of somebody else's. `base` is the list that person changed, `mine` what they made of it.
 * Only what they added, changed or removed is carried over; every other item stays as it is in `theirs`.
 */
export function mergeChecklist(base: CheckItem[], mine: CheckItem[], theirs: CheckItem[]): CheckItem[] {
  const before = new Map(base.map((c) => [c.id, JSON.stringify(c)]));
  const kept = new Set(mine.map((c) => c.id));
  const changed = new Map(mine.filter((c) => before.get(c.id) !== JSON.stringify(c)).map((c) => [c.id, c]));
  const out = theirs.filter((c) => kept.has(c.id) || !before.has(c.id)).map((c) => changed.get(c.id) ?? c);
  const there = new Set(out.map((c) => c.id));
  return [...out, ...[...changed.values()].filter((c) => !there.has(c.id))];
}
