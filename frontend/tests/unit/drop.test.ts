import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromSnapshot } from '../../lib/board-core.ts';
import { dropFor, isNoop } from '../../lib/drop.ts';
import type { BoardSnapshot, Task } from '../../lib/types.ts';

const B = 'b';
const t = (id: string, listId: string, position: string): Task => ({
  id, number: 1, boardId: B, listId, position, version: 1, title: id, description: '', priority: 'none', dueOn: null,
  assigneeIds: [], labelIds: [], checklist: [], commentCount: 0, archived: false, createdBy: 'u', createdAt: '', updatedAt: '',
});
const snap: BoardSnapshot = {
  seq: 0,
  board: { id: B, workspaceId: 'w', name: 'x', archived: false },
  lists: [
    { id: 'L1', boardId: B, name: 'One', position: 'a0', archived: false },
    { id: 'L2', boardId: B, name: 'Two', position: 'a1', archived: false },
  ],
  tasks: [t('a', 'L1', 'a0'), t('b', 'L1', 'a1'), t('c', 'L1', 'a2'), t('x', 'L2', 'a0')],
};
const state = fromSnapshot(snap, B);

test('moving down within a list lands after the target', () => {
  assert.deepEqual(dropFor(state, 'a', { kind: 'task', id: 'c', listId: 'L1' }), { listId: 'L1', afterId: 'c' });
});

test('moving up within a list lands before the target', () => {
  assert.deepEqual(dropFor(state, 'c', { kind: 'task', id: 'a', listId: 'L1' }), { listId: 'L1', afterId: null });
  assert.deepEqual(dropFor(state, 'c', { kind: 'task', id: 'b', listId: 'L1' }), { listId: 'L1', afterId: 'a' });
});

test('dropping on another list lands on a task there, before or after', () => {
  assert.deepEqual(dropFor(state, 'a', { kind: 'task', id: 'x', listId: 'L2' }), { listId: 'L2', afterId: null });
});

test('dropping on the bottom of a column appends', () => {
  assert.deepEqual(dropFor(state, 'a', { kind: 'list', listId: 'L2' }), { listId: 'L2', afterId: 'x' });
  assert.deepEqual(dropFor(state, 'a', { kind: 'list', listId: 'L1' }), { listId: 'L1', afterId: 'c' });
});

test('dropping where the task already is is a no-op', () => {
  assert.equal(isNoop(state, 'b', { listId: 'L1', afterId: 'a' }), true);
  assert.equal(isNoop(state, 'b', { listId: 'L1', afterId: null }), false);
  assert.equal(isNoop(state, 'a', { listId: 'L2', afterId: null }), false);
});
