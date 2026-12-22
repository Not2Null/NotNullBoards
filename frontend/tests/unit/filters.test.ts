import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matches, readFilters, sortTasks, writeFilters, type Filters } from '../../lib/filters.ts';
import type { Task } from '../../lib/types.ts';

const base: Filters = { q: '', person: '', label: '', priority: '', due: 'any', sort: 'manual', dir: 'asc' };
const t = (over: Partial<Task>): Task => ({
  id: 'x', number: 1, boardId: 'b', listId: 'l', position: 'a0', version: 1, title: 'Write docs', description: '',
  priority: 'none', dueOn: null, assigneeIds: [], labelIds: [], checklist: [], commentCount: 0, archived: false,
  createdBy: 'u', createdAt: '', updatedAt: '', ...over,
});

test('unknown URL values fall back to defaults', () => {
  const f = readFilters(new URLSearchParams('priority=nope&due=soon&sort=zzz&dir=sideways&q=  hi'));
  assert.equal(f.priority, '');
  assert.equal(f.due, 'any');
  assert.equal(f.sort, 'manual');
  assert.equal(f.dir, 'asc');
  assert.equal(f.q, '  hi');
});

test('defaults are removed from the URL', () => {
  const out = writeFilters(new URLSearchParams('q=a&due=today'), { due: 'any', q: 'b' });
  assert.equal(out.toString(), 'q=b');
});

test('search matches title, description and task number', () => {
  const task = t({ title: 'Invoice page', description: 'contrast', number: 42 });
  assert.equal(matches(task, { ...base, q: 'invoice' }, '2026-12-22'), true);
  assert.equal(matches(task, { ...base, q: 'CONTRAST' }, '2026-12-22'), true);
  assert.equal(matches(task, { ...base, q: '#42' }, '2026-12-22'), true);
  assert.equal(matches(task, { ...base, q: 'login' }, '2026-12-22'), false);
});

test('due filters use the day as a string, so timezones do not move tasks', () => {
  const today = '2026-12-22';
  assert.equal(matches(t({ dueOn: '2026-12-21' }), { ...base, due: 'overdue' }, today), true);
  assert.equal(matches(t({ dueOn: '2026-12-22' }), { ...base, due: 'overdue' }, today), false);
  assert.equal(matches(t({ dueOn: '2026-12-22' }), { ...base, due: 'today' }, today), true);
  assert.equal(matches(t({ dueOn: '2026-12-28' }), { ...base, due: 'week' }, today), true);
  assert.equal(matches(t({ dueOn: '2027-01-05' }), { ...base, due: 'week' }, today), false);
  assert.equal(matches(t({ dueOn: null }), { ...base, due: 'none' }, today), true);
});

test('person, label and priority filters', () => {
  const task = t({ assigneeIds: ['p1'], labelIds: ['l1'], priority: 'high' });
  assert.equal(matches(task, { ...base, person: 'p1', label: 'l1', priority: 'high' }, '2026-01-01'), true);
  assert.equal(matches(task, { ...base, person: 'p2' }, '2026-01-01'), false);
});

test('sorting by due date puts missing dates last, and ties break on number', () => {
  const a = t({ id: 'a', number: 3, dueOn: '2026-12-30' });
  const b = t({ id: 'b', number: 1, dueOn: null });
  const c = t({ id: 'c', number: 2, dueOn: '2026-12-30' });
  assert.deepEqual(sortTasks([a, b, c], 'due', 'asc').map((x) => x.id), ['c', 'a', 'b']);
  const later = t({ id: 'later', number: 9, dueOn: '2026-12-31' });
  assert.deepEqual(sortTasks([a, b, later], 'due', 'desc').map((x) => x.id), ['later', 'a', 'b']);
});

test('sorting by priority ranks urgent first', () => {
  const xs = [t({ id: 'low', priority: 'low' }), t({ id: 'urgent', priority: 'urgent' }), t({ id: 'none' })];
  assert.deepEqual(sortTasks(xs, 'priority', 'asc').map((x) => x.id), ['urgent', 'low', 'none']);
});
