import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { addTask, join, team, testServer } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

test("sixty simultaneous moves by six people: nothing lost, nothing doubled, one order", async () => {
  const t = await team(server, ["member", "member", "admin", "viewer"]);
  const people = [t.owner, t.member, t.admin, await join(server, t.owner, t.workspace.id, "member"), await join(server, t.owner, t.workspace.id, "member"), t.owner];
  const tasks = [];
  for (let i = 0; i < 12; i++) tasks.push(await addTask(t.member, t.list.id, `Task ${i}`));
  const start = await t.member.ok("GET", `/boards/${t.board.id}`);

  const results = await Promise.all(Array.from({ length: 60 }, (_, i) => {
    const task = tasks[(i * 7) % 12];
    const before = tasks[(i * 5 + 3) % 12];
    return people[i % 6].send("POST", `/tasks/${task.id}/move`, {
      listId: i % 3 ? t.done.id : t.list.id, afterId: i % 4 === 0 || before.id === task.id ? null : before.id }, { "X-Mutation-Id": randomUUID() });
  }));
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);

  const boards = await Promise.all([...people, t.viewer].map((p) => p.ok("GET", `/boards/${t.board.id}`)));
  for (const board of boards) assert.deepEqual(board, boards[0], "everybody gets the same board");
  const [final] = boards;
  assert.deepEqual(final.tasks.map((x) => x.id).sort(), tasks.map((x) => x.id).sort());
  assert.equal(new Set(final.tasks.map((x) => `${x.listId} ${x.position}`)).size, 12);

  const { seq, events } = await t.viewer.ok("GET", `/boards/${t.board.id}?since=${start.seq}`);
  assert.deepEqual(events.map((e) => e.seq), Array.from({ length: seq - start.seq }, (_, i) => start.seq + 1 + i), "no gap in seq");
  const replayed = new Map(start.tasks.map((x) => [x.id, x]));
  for (const e of events) replayed.set(e.task.id, e.task);
  assert.deepEqual(final.tasks, final.tasks.map((x) => replayed.get(x.id)), "events lead to the same board");
});

test("simultaneous new tasks get different numbers and places", async () => {
  const t = await team(server);
  const made = await Promise.all(Array.from({ length: 20 }, (_, i) => addTask(i % 2 ? t.owner : t.member, t.list.id, `T${i}`)));
  assert.deepEqual(made.map((x) => x.number).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal(new Set(made.map((x) => x.position)).size, 20);
});

test("one mutation id runs once, also when the copies arrive together", async () => {
  const t = await team(server);
  const id = { "X-Mutation-Id": randomUUID() };
  const answers = await Promise.all(Array.from({ length: 8 }, () => t.member.send("POST", `/lists/${t.list.id}/tasks`, { title: "Once" }, id)));
  assert.deepEqual([...new Set(answers.map((a) => a.status))], [200]);
  assert.equal(new Set(answers.map((a) => a.body.task.id)).size, 1);
  assert.equal((await t.member.ok("GET", `/boards/${t.board.id}`)).tasks.length, 1);

  assert.equal((await t.member.send("POST", `/lists/${t.list.id}/tasks`, { title: "Other" }, id)).body.error.code, "MUTATION_REUSED");
  await t.owner.ok("POST", `/lists/${t.list.id}/tasks`, { title: "Other" }, id); // ids belong to a person
  assert.equal((await t.member.send("POST", `/lists/${t.list.id}/tasks`, { title: "x" }, { "X-Mutation-Id": "nope" })).status, 400);

  // A refused change isn't remembered: the same request may succeed later under the same id.
  const later = { "X-Mutation-Id": randomUUID() };
  await t.member.ok("PATCH", `/lists/${t.done.id}`, { archived: true });
  assert.equal((await t.member.send("POST", `/lists/${t.done.id}/tasks`, { title: "Later" }, later)).status, 409);
  await t.member.ok("PATCH", `/lists/${t.done.id}`, { archived: false });
  await t.member.ok("POST", `/lists/${t.done.id}/tasks`, { title: "Later" }, later);

  const { comment } = await t.member.ok("POST", `/tasks/${answers[0].body.task.id}/comments`, { body: "x" });
  const remove = { "X-Mutation-Id": randomUUID() };
  for (let i = 0; i < 2; i++) assert.equal((await t.member.send("DELETE", `/comments/${comment.id}`, undefined, remove)).status, 204);

  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  assert.equal((await t.member.send("POST", `/lists/${t.list.id}/tasks`, { title: "Once" }, id)).status, 404, "a stored answer isn't shown after access ended");
});

test("stale edits: the same field conflicts, different fields merge", async () => {
  const t = await team(server);
  const task = await addTask(t.member, t.list.id, "Start");
  const both = await Promise.all([t.owner, t.member].map((p, i) => p.send("PATCH", `/tasks/${task.id}`, { version: 1, title: `By ${i}` })));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const lost = both.find((r) => r.status === 409).body.error;
  const won = both.find((r) => r.status === 200).body.task;
  assert.equal(lost.code, "TASK_STALE");
  assert.deepEqual(lost.current, won);

  await t.owner.ok("PATCH", `/tasks/${task.id}`, { version: 1, priority: "high" });
  await t.owner.ok("POST", `/tasks/${task.id}/move`, { listId: t.done.id, afterId: null });
  const merged = (await t.member.ok("PATCH", `/tasks/${task.id}`, { version: 1, description: "Mine" })).task;
  assert.deepEqual([merged.title, merged.priority, merged.description, merged.listId], [won.title, "high", "Mine", t.done.id]);
  assert.equal((await t.member.send("PATCH", `/tasks/${task.id}`, { version: 99, title: "Future" })).status, 409);
});

test("since: too old or from another life gives the whole board", async () => {
  const t = await team(server);
  for (let i = 0; i < 4; i++) await addTask(t.member, t.list.id, `T${i}`);
  const get = (since) => t.member.ok("GET", `/boards/${t.board.id}?since=${since}`);
  assert.deepEqual(await get(6), { seq: 6, events: [] });
  assert.ok((await get(7)).board);
  await server.sql("DELETE FROM tickln.events WHERE board_id = $1 AND seq <= 3", [t.board.id]);
  assert.ok((await get(1)).board);
  assert.equal((await get(3)).events.length, 3);
});

test("moving next to archived tasks and to a task that just left", async () => {
  const t = await team(server);
  const [a, b, c] = [await addTask(t.member, t.list.id, "a"), await addTask(t.member, t.list.id, "b"), await addTask(t.member, t.list.id, "c")];
  const order = async (list = t.list) => (await t.member.ok("GET", `/boards/${t.board.id}`)).tasks.filter((x) => x.listId === list.id).map((x) => x.title).join("");
  await t.member.ok("PATCH", `/tasks/${b.id}`, { version: 1, archived: true });
  assert.equal((await t.member.ok("POST", `/tasks/${c.id}/move`, { listId: t.list.id, afterId: a.id })).task.version, 1, "already there");
  await t.member.ok("POST", `/tasks/${c.id}/move`, { listId: t.list.id, afterId: null });
  assert.equal(await order(), "ca");
  await t.member.ok("PATCH", `/tasks/${b.id}`, { version: 2, archived: false });
  assert.equal(await order(), "cab");
  await t.member.ok("POST", `/tasks/${a.id}/move`, { listId: t.done.id, afterId: null });
  await t.member.ok("POST", `/tasks/${c.id}/move`, { listId: t.list.id, afterId: a.id });
  assert.equal(await order(), "bc", "the neighbour left, so the task goes to the end");
  for (let i = 0; i < 40; i++) await t.member.ok("POST", `/tasks/${i % 2 ? b.id : c.id}/move`, { listId: t.done.id, afterId: a.id });
  assert.equal(await order(t.done), "abc");
});

test("two owners who leave at the same moment can't leave the workspace without one", async () => {
  const t = await team(server, ["admin"]);
  await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${t.admin.user.id}`, { role: "owner" });
  const left = await Promise.all([t.owner, t.admin].map((p) => p.send("DELETE", `/workspaces/${t.workspace.id}/members/${p.user.id}`)));
  assert.deepEqual(left.map((r) => r.status).sort(), [204, 409]);
});
