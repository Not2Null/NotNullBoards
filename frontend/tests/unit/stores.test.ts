// The real stores against a server and a socket that this file plays.
import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BoardEvent, List, Task } from '../../lib/types.ts';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

type Handler = (message?: unknown) => void;
type Ack = { ok: true; seq: number } | { ok: false; code: string };
const handlers: Record<string, Handler> = {};
let joinReply: Ack = { ok: true, seq: 1 };
let emitted: string[] = [];
const joins = () => emitted.filter((n) => n === 'board:join').length;
Object.assign(globalThis, {
  fakeSocket: {
    connected: true,
    active: true,
    on: (name: string, fn: Handler) => (handlers[name] = fn),
    emit(name: string, _body: unknown, ack?: (a: Ack) => void) {
      emitted.push(name);
      ack?.(joinReply);
    },
    disconnect() {},
    connect() {},
  },
});
const reconnect = async () => {
  handlers.disconnect!('transport close');
  handlers.connect!();
  await tick(20);
};

type Call = { method: string; path: string; id: string | null; body: Record<string, unknown>; answer: (status: number, body?: unknown) => void; fail: () => void };
let calls: Call[] = [];
globalThis.fetch = ((url: string, init: RequestInit) =>
  new Promise<Response>((resolve, reject) => {
    calls.push({
      method: init.method!,
      path: url.replace('/api', ''),
      id: new Headers(init.headers).get('X-Mutation-Id'),
      body: init.body ? JSON.parse(String(init.body)) : {},
      answer: (status, body) => resolve(new Response(status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), { status })),
      fail: () => reject(new TypeError('network')),
    });
  })) as typeof fetch;
const next = async (method: string, path: RegExp): Promise<Call> => {
  for (let i = 0; i < 200; i++) {
    const k = calls.findIndex((c) => c.method === method && path.test(c.path));
    if (k >= 0) return calls.splice(k, 1)[0]!;
    await tick(2);
  }
  throw new Error(`no ${method} ${path}`);
};

const { boardStore } = await import('../../lib/board-store.ts');
const { realtime } = await import('../../lib/realtime.ts');
const { useSession } = await import('../../lib/session-store.ts');
const { useToasts } = await import('../../lib/toast-store.ts');
const { useWorkspaces } = await import('../../lib/workspace-store.ts');
const S = () => boardStore.getState();

const list = (id: string, position: string, name = id): List => ({ id, boardId: 'b', name, position, archived: false });
const task = (over: Partial<Task> = {}): Task => ({
  id: 't', number: 1, boardId: 'b', listId: 'A', position: 'a0', version: 1, title: 'Old', description: '', priority: 'none', dueOn: null,
  assigneeIds: [], labelIds: [], checklist: [], commentCount: 0, archived: false, createdBy: 'u', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
});
const comment = (id: string, body = id) => ({ id, taskId: 't', userId: 'other', body, createdAt: '2026-01-01T00:00:00Z' });
type News = BoardEvent extends infer E ? (E extends BoardEvent ? Omit<E, 'seq' | 'boardId' | 'mutationId' | 'userId'> : never) : never;
const event = (seq: number, news: News, mutationId: string | null = null) => handlers.event!({ seq, boardId: 'b', mutationId, userId: 'other', ...news });
const down = { error: { code: 'UNAVAILABLE', message: 'x' } };
const snapshot = () => ({
  seq: 1, board: { id: 'b', workspaceId: 'w', name: 'Board', archived: false }, lists: [list('A', 'a0'), list('B', 'a1'), list('C', 'a2')], tasks: [task()],
});

beforeEach(async () => {
  joinReply = { ok: true, seq: 1 };
  S().reset();
  calls = [];
  realtime.start();
  const opening = S().open('b', 'u');
  (await next('GET', /^\/boards\/b$/)).answer(200, snapshot());
  await opening;
  await tick(5);
  emitted = [];
});

test('a failed move is put back, also when two overlapping ones fail', async () => {
  const one = S().moveTask('t', 'B', null);
  assert.equal(S().tasks.t!.listId, 'B');
  const two = S().moveTask('t', 'C', null);
  assert.equal(S().tasks.t!.listId, 'C');
  (await next('POST', /move$/)).fail();
  (await next('POST', /move$/)).fail();
  await Promise.all([one, two]);
  assert.equal(S().tasks.t!.listId, 'A');
});

test('overlapping edits: what fails leaves the screen, what is saved stays', async () => {
  const both = [S().saveTask('t', { title: 'Never saved' }), S().saveTask('t', { priority: 'high' })];
  assert.deepEqual([S().tasks.t!.title, S().tasks.t!.priority], ['Never saved', 'high']);
  (await next('PATCH', /tasks/)).answer(503, down);
  (await next('PATCH', /tasks/)).answer(503, down);
  await Promise.all(both);
  assert.deepEqual([S().tasks.t!.title, S().tasks.t!.priority], ['Old', 'none']);

  const again = [S().saveTask('t', { title: 'Never saved' }), S().saveTask('t', { priority: 'high' })];
  (await next('PATCH', /tasks/)).answer(503, down);
  (await next('PATCH', /tasks/)).answer(200, { task: task({ version: 2, priority: 'high' }) });
  await Promise.all(again);
  assert.deepEqual([S().tasks.t!.title, S().tasks.t!.priority], ['Old', 'high']);
});

test('somebody else’s change stays when mine fails', async () => {
  const mine = S().saveTask('t', { title: 'Mine' });
  const call = await next('PATCH', /tasks/);
  event(2, { type: 'task', task: task({ version: 2, priority: 'low' }) });
  assert.deepEqual([S().tasks.t!.title, S().tasks.t!.priority], ['Mine', 'low']);
  call.fail();
  await mine;
  assert.deepEqual([S().tasks.t!.title, S().tasks.t!.priority], ['Old', 'low']);
});

test('late answers don’t undo newer events about lists, boards and tasks', async () => {
  const rename = S().renameList('A', 'Mine');
  const listCall = await next('PATCH', /lists/);
  event(2, { type: 'list', list: list('A', 'a0', 'Mine') }, listCall.id);
  event(3, { type: 'list', list: list('A', 'a0', 'Newer') });
  assert.equal(S().lists.A!.name, 'Newer');
  listCall.answer(200, { list: list('A', 'a0', 'Mine') });
  await rename;
  assert.deepEqual([S().seq, S().lists.A!.name], [3, 'Newer']);

  const board = (name: string) => ({ id: 'b', workspaceId: 'w', name, archived: false });
  const boardRename = S().renameBoard('Mine');
  const boardCall = await next('PATCH', /boards/);
  event(4, { type: 'board', board: board('Mine') });
  event(5, { type: 'board', board: board('Newer') });
  boardCall.answer(200, { board: board('Mine') });
  await boardRename;
  assert.equal(S().board!.name, 'Newer');

  const save = S().saveTask('t', { title: 'Mine' });
  const taskCall = await next('PATCH', /tasks/);
  event(6, { type: 'task', task: task({ version: 2, title: 'Mine' }) });
  event(7, { type: 'task', task: task({ version: 3, title: 'Mine', archived: true }) });
  taskCall.answer(200, { task: task({ version: 2, title: 'Mine' }) });
  await save;
  assert.equal(S().tasks.t, undefined, 'an archived task stays away');
  event(8, { type: 'task', task: task({ version: 4, title: 'Mine' }) });
  assert.equal(S().tasks.t!.version, 4, 'until it is restored');
});

test('an answer without its event is taken, and the event changes nothing', async () => {
  const rename = S().renameList('A', 'Mine');
  (await next('PATCH', /lists/)).answer(200, { list: list('A', 'a0', 'Mine') });
  await rename;
  assert.equal(S().lists.A!.name, 'Mine');
  event(2, { type: 'list', list: list('A', 'a0', 'Mine') });
  event(3, { type: 'list', list: list('A', 'a0', 'Newer') });
  assert.equal(S().lists.A!.name, 'Newer');
});

test('details that were read before a new comment don’t hide it', async () => {
  const first = S().loadDetail('t');
  (await next('GET', /^\/tasks\/t$/)).answer(200, { task: task(), comments: [], activity: [] });
  await first;
  void S().loadDetail('t');
  const slow = await next('GET', /^\/tasks\/t$/);
  event(2, { type: 'comment', comment: comment('c1'), commentCount: 1 });
  slow.answer(200, { task: task(), comments: [], activity: [] });
  await tick(5);
  assert.deepEqual(S().detail.t!.comments.map((c) => c.id), ['c1']);
  (await next('GET', /^\/tasks\/t$/)).answer(200, { task: task({ commentCount: 1 }), comments: [comment('c1')], activity: [] });
  await tick(5);
  assert.deepEqual([S().detail.t!.comments.length, S().tasks.t!.commentCount], [1, 1]);
});

test('an edited comment takes the place of the old one only with a higher version', async () => {
  const two = (id: string, body: string, version?: number) => ({ ...comment(id, body), ...(version ? { version } : {}) });
  const first = S().loadDetail('t');
  (await next('GET', /^\/tasks\/t$/)).answer(200, { task: task({ commentCount: 2 }), comments: [two('c1', 'One', 1), two('c2', 'Two', 1)], activity: [] });
  await first;
  const shown = () => S().detail.t!.comments.map((c) => c.body);

  event(2, { type: 'comment', comment: two('c1', 'One, edited', 2), commentCount: 2 });
  assert.deepEqual(shown(), ['One, edited', 'Two'], 'a higher version replaces it where it stands');
  event(3, { type: 'comment', comment: two('c1', 'Older', 1), commentCount: 2 });
  event(4, { type: 'comment', comment: two('c1', 'Same version, other words', 2), commentCount: 2 });
  event(5, { type: 'comment', comment: two('c1', 'No version counts as the first'), commentCount: 2 });
  event(6, { type: 'comment', comment: two('c1', '', 3), commentCount: 2 });
  event(7, { type: 'comment', comment: two('c3', ''), commentCount: 2 });
  assert.deepEqual(shown(), ['One, edited', 'Two'], 'lower, equal and unversioned ones and empty text change nothing');

  // The answer to my own save arrives after somebody's newer one, and a read from before both does too.
  event(8, { type: 'comment', comment: two('c2', 'Newest', 3), commentCount: 2 });
  S().takeComment(two('c2', 'My late answer', 2));
  const late = S().loadDetail('t');
  (await next('GET', /^\/tasks\/t$/)).answer(200, { task: task({ commentCount: 2 }), comments: [two('c1', 'One', 1), two('c2', 'Two', 1)], activity: [] });
  await late;
  assert.deepEqual(shown(), ['One, edited', 'Newest']);
});

test('an edit begun while my own save runs counts that save as seen', async () => {
  const one = S().saveTask('t', { title: 'First' });
  const seen = S().tasks.t!.version;
  (await next('PATCH', /tasks/)).answer(200, { task: task({ version: 2, title: 'First' }) });
  await one;
  void S().saveTask('t', { title: 'Second' }, seen);
  const sent = await next('PATCH', /tasks/);
  assert.equal(sent.body.version, 2);
  sent.answer(200, { task: task({ version: 3, title: 'Second' }) });
});

test('a gap is fetched and applied in order', async () => {
  event(3, { type: 'list', list: list('A', 'a0', 'Three') });
  const at = (seq: number, name: string) => ({ seq, boardId: 'b', mutationId: null, userId: 'o', type: 'list', list: list('A', 'a0', name) });
  (await next('GET', /since=1/)).answer(200, { seq: 3, events: [at(2, 'Two'), at(3, 'Three')] });
  await tick(5);
  assert.deepEqual([S().seq, S().lists.A!.name], [3, 'Three']);
});

test('a join the server couldn’t answer is tried again, but not after leaving', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  try {
    joinReply = { ok: false, code: 'UNAVAILABLE' };
    handlers.disconnect!('transport close');
    handlers.connect!();
    await settle();
    assert.deepEqual([joins(), S().live], [1, false]);
    mock.timers.tick(2000);
    await settle();
    assert.equal(joins(), 2);
    joinReply = { ok: true, seq: 1 };
    mock.timers.tick(2000);
    await settle();
    assert.deepEqual([joins(), S().live], [3, true]);

    joinReply = { ok: false, code: 'TIMEOUT' };
    handlers.connect!();
    await settle();
    S().close();
    mock.timers.tick(10_000);
    await settle();
    assert.equal(joins(), 4);
  } finally {
    mock.timers.reset();
  }
});

test('somebody removed while offline doesn’t keep the board', async () => {
  joinReply = { ok: false, code: 'NOT_FOUND' };
  await reconnect();
  assert.deepEqual([S().status, Object.keys(S().tasks)], ['missing', []]);
});

test('leaving a board and reconnecting doesn’t put me back on it', async () => {
  S().close();
  await reconnect();
  assert.equal(joins(), 0);
  await S().open('b', 'u');
  await tick(5);
  assert.deepEqual([joins(), S().live], [1, true], 'opening it again does');
});

test('a create without an answer is repeated with the same id, any other with a new one', async () => {
  const add = async (title: string, end: (c: Call) => void) => {
    const adding = S().createTask('A', title);
    const call = await next('POST', /lists\/A\/tasks/);
    end(call);
    return { id: call.id, out: await adding };
  };
  const lost = await add('Milk', (c) => c.fail());
  assert.deepEqual([lost.out.ok, Object.keys(S().tasks)], [false, ['t']]);
  assert.match(lost.out.ok ? '' : lost.out.message, /may or may not be saved/);
  const other = await add('Bread', (c) => c.answer(422, { error: { code: 'VALIDATION', message: 'x' } }));
  assert.notEqual(other.id, lost.id);
  const proxied = await add('Milk', (c) => c.answer(500, 'Internal Server Error'));
  assert.equal(proxied.id, lost.id);
  const saved = await add('Milk', (c) => c.answer(200, { task: task({ id: 'm', title: 'Milk' }) }));
  assert.deepEqual([saved.id, saved.out.ok], [lost.id, true]);
  assert.notEqual((await add('Milk', (c) => c.answer(200, { task: task({ id: 'm2', title: 'Milk' }) }))).id, lost.id, 'a second one on purpose is a new one');
  assert.notEqual((await add('Bread', (c) => c.fail())).id, other.id, 'a refused one was not saved');
});

test('when the event says it was saved, a lost answer is no failure', async () => {
  const adding = S().createTask('A', 'Milk');
  const call = await next('POST', /lists\/A\/tasks/);
  event(2, { type: 'task', task: task({ id: 'm', title: 'Milk', position: 'a1' }) }, call.id);
  assert.deepEqual(Object.keys(S().tasks), ['t', 'm'], 'the temporary slip made room');
  call.fail();
  assert.deepEqual(await adding, { ok: true });
});

test('the next person on this tab finds nothing of the last one', async () => {
  const user = (id: string) => ({ id, name: id, email: `${id}@x.example`, color: '#000000', demo: false });
  const me = async (id: string) => (await next('GET', /^\/me$/)).answer(200, { user: user(id), workspaces: [{ id: `w-${id}`, name: id, role: 'owner' }] });
  const loading = useSession.getState().load();
  await me('ana');
  await loading;
  const opening = S().open('b', 'ana');
  (await next('GET', /^\/boards\/b$/)).answer(200, snapshot());
  await opening;
  S().setDraft('t', 'title', { text: 'Private', seen: 1 });
  const reading = useWorkspaces.getState().load('w-ana');
  const lateWorkspace = await next('GET', /^\/workspaces\/w-ana$/);
  const moving = S().moveTask('t', 'B', null);
  const lateMove = await next('POST', /move$/);

  // Somebody else signs in, in another tab: this one learns it from /me.
  const asking = useSession.getState().refreshWorkspaces();
  await me('ben');
  await asking;
  const empty = () => [useSession.getState().user?.id, S().boardId, Object.keys(S().tasks), S().drafts, Object.keys(useWorkspaces.getState().byId), useToasts.getState().toasts];
  assert.deepEqual(empty(), ['ben', '', [], {}, [], []]);
  lateWorkspace.answer(200, { workspace: { id: 'w-ana', name: 'Ana’s' }, members: [], boards: [], labels: [] });
  lateMove.fail();
  await Promise.all([reading, moving]);
  assert.deepEqual(empty(), ['ben', '', [], {}, [], []], 'late answers are dropped too');

  // The same board in memory is not enough for another person.
  const first = S().open('b', 'ben');
  (await next('GET', /^\/boards\/b$/)).answer(200, snapshot());
  await first;
  void S().open('b', 'cleo');
  assert.deepEqual([S().userId, Object.keys(S().tasks)], ['cleo', []]);

  const ending = useSession.getState().refreshWorkspaces();
  (await next('GET', /^\/me$/)).answer(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } });
  await ending;
  assert.deepEqual([useSession.getState().status, S().boardId, S().status], ['anon', '', 'idle']);
});

test('only a 401 means signed out', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const settle = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };
  try {
    useSession.setState({ status: 'loading', user: null });
    calls = [];
    void useSession.getState().load();
    await settle();
    for (const end of [(c: Call) => c.answer(500, 'Internal Server Error'), (c: Call) => c.answer(503, down), (c: Call) => c.fail()]) {
      end(calls.pop()!);
      for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
      assert.equal(useSession.getState().status, 'offline');
      mock.timers.tick(4000);
      await settle();
    }
    calls.pop()!.answer(401, { error: { code: 'UNAUTHENTICATED', message: 'x' } });
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    assert.equal(useSession.getState().status, 'anon');
  } finally {
    mock.timers.reset();
  }
});
