import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEvents,
  changedFields,
  emptyBoard,
  fromSnapshot,
  mergeChecklist,
  positionAfter,
  predecessorId,
  putTask,
  tasksInList,
} from '../../lib/board-core.ts';
import type { BoardEvent, BoardSnapshot, Task } from '../../lib/types.ts';

const BOARD = 'b1';

function task(over: Partial<Task> & { id: string }): Task {
  return {
    number: 1,
    boardId: BOARD,
    listId: 'l1',
    position: 'a0',
    version: 1,
    title: 'Task',
    description: '',
    priority: 'none',
    dueOn: null,
    assigneeIds: [],
    labelIds: [],
    checklist: [],
    commentCount: 0,
    archived: false,
    createdBy: 'u1',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  };
}

function snapshot(seq: number, tasks: Task[]): BoardSnapshot {
  return {
    seq,
    board: { id: BOARD, workspaceId: 'w1', name: 'Board', archived: false },
    lists: [
      { id: 'l1', boardId: BOARD, name: 'Todo', position: 'a0', archived: false },
      { id: 'l2', boardId: BOARD, name: 'Doing', position: 'a1', archived: false },
    ],
    tasks,
  };
}

function taskEvent(seq: number, t: Task, mutationId: string | null = null): BoardEvent {
  return { seq, boardId: BOARD, mutationId, userId: 'u2', type: 'task', task: t };
}

test('snapshot drops archived rows and keeps the sequence number', () => {
  const s = fromSnapshot(snapshot(7, [task({ id: 'a' }), task({ id: 'b', archived: true })]), BOARD);
  assert.equal(s.seq, 7);
  assert.deepEqual(Object.keys(s.tasks), ['a']);
  assert.equal(Object.keys(s.lists).length, 2);
});

test('events apply in order and bump the sequence number', () => {
  const start = fromSnapshot(snapshot(3, []), BOARD);
  const r = applyEvents(start, [taskEvent(5, task({ id: 'x' })), taskEvent(4, task({ id: 'y' }))]);
  assert.equal(r.gap, false);
  assert.equal(r.state.seq, 5);
  assert.deepEqual(Object.keys(r.state.tasks).sort(), ['x', 'y']);
});

test('a duplicate or older event is ignored, so an echo of our own change is harmless', () => {
  const start = fromSnapshot(snapshot(3, []), BOARD);
  const once = applyEvents(start, [taskEvent(4, task({ id: 'x', title: 'A' }), 'm1')]).state;
  const twice = applyEvents(once, [taskEvent(4, task({ id: 'x', title: 'A' }), 'm1')]).state;
  assert.equal(twice, once);
});

test('a skipped sequence number stops the run and returns the rest for catch-up', () => {
  const start = fromSnapshot(snapshot(3, []), BOARD);
  const r = applyEvents(start, [taskEvent(4, task({ id: 'x' })), taskEvent(6, task({ id: 'z' })), taskEvent(7, task({ id: 'w' }))]);
  assert.equal(r.gap, true);
  assert.equal(r.state.seq, 4);
  assert.deepEqual(
    r.rest.map((e) => e.seq),
    [6, 7],
  );
  assert.equal(r.state.tasks['z'], undefined);
});

test('an older version never overwrites a newer one', () => {
  const s = putTask(emptyBoard(BOARD), task({ id: 'x', version: 5, title: 'new' }));
  const after = putTask(s, task({ id: 'x', version: 3, title: 'old' }));
  assert.equal(after.tasks['x']!.title, 'new');
});

test('an archived task leaves the board', () => {
  const s = putTask(emptyBoard(BOARD), task({ id: 'x' }));
  const after = putTask(s, task({ id: 'x', version: 2, archived: true }));
  assert.equal(after.tasks['x'], undefined);
});

test('a task for another board is ignored', () => {
  const s = putTask(emptyBoard(BOARD), task({ id: 'x', boardId: 'other' }));
  assert.equal(Object.keys(s.tasks).length, 0);
});

test('comment events set the count on a task we hold', () => {
  const base = fromSnapshot(snapshot(0, [task({ id: 'x', commentCount: 2 })]), BOARD);
  const up = applyEvents(base, [
    { seq: 1, boardId: BOARD, mutationId: null, userId: 'u2', type: 'comment', commentCount: 3, comment: { id: 'c', taskId: 'x', userId: 'u2', body: 'hi', createdAt: '' } },
  ]).state;
  assert.equal(up.tasks['x']!.commentCount, 3);
  const down = applyEvents(up, [{ seq: 2, boardId: BOARD, mutationId: null, userId: 'u2', type: 'comment-removed', commentCount: 2, id: 'c', taskId: 'x' }]).state;
  assert.equal(down.tasks['x']!.commentCount, 2);
});

test('positions: top, between, and the end, never equal to a neighbour', () => {
  const s = fromSnapshot(
    snapshot(0, [task({ id: 'a', position: 'a0' }), task({ id: 'b', position: 'a1' }), task({ id: 'c', position: 'a2' })]),
    BOARD,
  );
  const top = positionAfter(s, 'l1', 'z', null);
  assert.ok(top < 'a0');
  const mid = positionAfter(s, 'l1', 'z', 'a');
  assert.ok(mid > 'a0' && mid < 'a1');
  const end = positionAfter(s, 'l1', 'z', 'c');
  assert.ok(end > 'a2');
  // the moving task is excluded from its own neighbours
  const moved = positionAfter(s, 'l1', 'b', 'a');
  assert.ok(moved > 'a0' && moved < 'a2');
});

test('the predecessor is the visible task just above', () => {
  const s = fromSnapshot(snapshot(0, [task({ id: 'a', position: 'a0' }), task({ id: 'b', position: 'a1' })]), BOARD);
  assert.equal(predecessorId(s, 'b'), 'a');
  assert.equal(predecessorId(s, 'a'), null);
  assert.deepEqual(
    tasksInList(s, 'l1').map((t) => t.id),
    ['a', 'b'],
  );
});

test('changedFields names only what differs', () => {
  const before = task({ id: 'x', title: 'A', priority: 'low' });
  const after = task({ id: 'x', title: 'B', priority: 'low', labelIds: ['l'] });
  assert.deepEqual(changedFields(before, after), ['title', 'labels']);
});

test('an archived task comes back only with a newer version', () => {
  const s = putTask(putTask(emptyBoard(BOARD), task({ id: 'x' })), task({ id: 'x', version: 3, archived: true }));
  assert.equal(putTask(s, task({ id: 'x', version: 2 })).tasks['x'], undefined);
  assert.equal(putTask(s, task({ id: 'x', version: 4 })).tasks['x']!.version, 4);
});

test('a checklist change is carried over item by item', () => {
  const item = (id: string, done = false, text = id) => ({ id, text, done });
  const base = [item('a'), item('b'), item('c')];
  const theirs = [item('c'), item('a', false, 'a, reworded'), item('new'), item('b')];
  assert.deepEqual(mergeChecklist(base, [item('a'), item('b', true), item('c')], theirs), [item('c'), item('a', false, 'a, reworded'), item('new'), item('b', true)], 'a tick');
  assert.deepEqual(mergeChecklist(base, [item('a'), item('c')], theirs).map((c) => c.id), ['c', 'a', 'new'], 'a removal');
  assert.deepEqual(mergeChecklist(base, [...base, item('mine')], theirs).map((c) => c.id), ['c', 'a', 'new', 'b', 'mine'], 'an addition');
  assert.deepEqual(mergeChecklist(base, [item('a', true), item('b'), item('c')], [item('c')]), [item('c'), item('a', true)], 'ticked here, removed there: my change is kept');
  assert.deepEqual(mergeChecklist(base, base, theirs), theirs);
});
