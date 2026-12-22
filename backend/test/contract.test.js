import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { addTask, Client, person, team, testServer } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

const TASK_KEYS = ["id", "number", "boardId", "listId", "position", "version", "title", "description", "priority", "dueOn", "assigneeIds", "labelIds",
  "checklist", "commentCount", "archived", "createdBy", "createdAt", "updatedAt"].sort();

test("account: register, reload, change, new password, sign out, sign in", async () => {
  const me = await person(server, "Ada");
  assert.deepEqual(Object.keys(me.user).sort(), ["color", "demo", "email", "id", "name"]);
  assert.deepEqual(await me.ok("GET", "/me"), { user: me.user, workspaces: [] });
  const { user } = await me.ok("PATCH", "/me", { name: " Ada L ", color: "#0F766E" });
  assert.deepEqual([user.name, user.color], ["Ada L", "#0f766e"]);

  const other = new Client(server);
  await other.ok("POST", "/auth/login", { email: user.email.toUpperCase(), password: "correct horse" });
  assert.equal((await me.send("POST", "/me/password", { current: "wrong", next: "another horse" })).body.error.fields.current, "This isn't your current password.");
  assert.equal((await me.send("POST", "/me/password", { current: "correct horse", next: "another horse" })).status, 204);
  assert.equal((await other.send("GET", "/me")).status, 401, "other sessions end with the old password");
  assert.equal((await me.send("GET", "/me")).status, 200);

  const old = me.cookie;
  assert.equal((await me.send("POST", "/auth/logout")).status, 204);
  me.cookie = old;
  assert.equal((await me.send("GET", "/me")).status, 401, "a copied cookie is dead after sign-out");
  assert.equal((await me.send("POST", "/auth/login", { email: user.email, password: "correct horse" })).body.error.code, "BAD_CREDENTIALS");
  await me.ok("POST", "/auth/login", { email: user.email, password: "another horse" });
});

test("workspace, members, labels, boards and lists", async () => {
  const t = await team(server);
  const { owner, member, workspace } = t;
  assert.equal((await owner.ok("PATCH", `/workspaces/${workspace.id}`, { name: "New name" })).workspace.name, "New name");
  const { label } = await member.ok("POST", `/workspaces/${workspace.id}/labels`, { name: "Bug", color: "red" });
  assert.equal((await member.send("POST", `/workspaces/${workspace.id}/labels`, { name: "bug", color: "blue" })).body.error.fields.name, "There is already a label with this name.");
  assert.equal((await member.ok("PATCH", `/workspaces/${workspace.id}/labels/${label.id}`, { color: "green" })).label.color, "green");
  assert.equal((await owner.ok("PATCH", `/workspaces/${workspace.id}/members/${member.user.id}`, { role: "admin" })).member.role, "admin");

  const seen = await member.ok("GET", `/workspaces/${workspace.id}`);
  assert.deepEqual(seen.members.map((m) => m.role), ["owner", "admin", "viewer"]);
  assert.deepEqual(seen.labels, [{ id: label.id, name: "Bug", color: "green" }]);
  assert.deepEqual(seen.boards, [t.board]);

  assert.equal((await member.ok("PATCH", `/lists/${t.done.id}`, { afterId: null, name: "Finished" })).list.name, "Finished");
  let board = await member.ok("GET", `/boards/${t.board.id}`);
  assert.deepEqual(board.lists.map((l) => l.id), [t.done.id, t.list.id]);
  await member.ok("PATCH", `/lists/${t.done.id}`, { afterId: t.list.id });
  board = await member.ok("GET", `/boards/${t.board.id}`);
  assert.deepEqual(board.lists.map((l) => l.id), [t.list.id, t.done.id]);

  const task = await addTask(member, t.list.id, "Inside");
  await member.ok("PATCH", `/lists/${t.list.id}`, { archived: true });
  assert.equal((await member.send("POST", `/lists/${t.list.id}/tasks`, { title: "x" })).body.error.code, "LIST_ARCHIVED");
  board = await member.ok("GET", `/boards/${t.board.id}`);
  assert.deepEqual([board.lists.length, board.tasks.length], [1, 0]);
  assert.deepEqual((await member.ok("GET", `/boards/${t.board.id}/archive`)).lists.map((l) => l.id), [t.list.id]);
  await member.ok("PATCH", `/lists/${t.list.id}`, { archived: false });
  const { events } = await member.ok("GET", `/boards/${t.board.id}?since=${board.seq}`);
  assert.deepEqual(events.map((e) => e.type), ["list", "task"], "restoring a list brings its tasks back to every screen");
  assert.equal(events[1].task.id, task.id);

  assert.equal((await member.ok("PATCH", `/boards/${t.board.id}`, { archived: true })).board.archived, true);
  assert.equal((await member.send("POST", `/lists/${t.list.id}/tasks`, { title: "x" })).body.error.code, "BOARD_ARCHIVED");
  await member.ok("PATCH", `/boards/${t.board.id}`, { archived: false, name: "Again" });

  assert.equal((await member.send("DELETE", `/workspaces/${workspace.id}`)).status, 403);
  assert.equal((await owner.send("DELETE", `/workspaces/${workspace.id}`)).status, 204);
  assert.equal((await owner.send("GET", `/boards/${t.board.id}`)).status, 404);
});

test("task: every field, comments, history, archive and restore", async () => {
  const t = await team(server);
  const { member } = t;
  const { label } = await member.ok("POST", `/workspaces/${t.workspace.id}/labels`, { name: "Bug", color: "red" });
  let task = await addTask(member, t.list.id, "  First  ");
  assert.deepEqual(Object.keys(task).sort(), TASK_KEYS);
  assert.deepEqual([task.title, task.number, task.version, task.dueOn], ["First", 1, 1, null]);

  const change = { title: "Changed", description: " keep\n spaces ", priority: "high", dueOn: "2028-02-29", assigneeIds: [t.viewer.user.id, member.user.id],
    labelIds: [label.id], checklist: [{ id: "a", text: "One", done: false }] };
  task = (await member.ok("PATCH", `/tasks/${task.id}`, { version: 1, ...change })).task;
  for (const [key, value] of Object.entries(change)) assert.deepEqual(task[key], value, key);
  assert.equal(task.version, 2);
  assert.equal((await member.ok("PATCH", `/tasks/${task.id}`, { version: 2, ...change })).task.version, 2, "the same values are no change");
  assert.equal((await member.ok("PATCH", `/tasks/${task.id}`, { version: 2, dueOn: null })).task.dueOn, null);

  const { comment } = await t.owner.ok("POST", `/tasks/${task.id}/comments`, { body: "Hello" });
  assert.equal((await member.send("DELETE", `/comments/${comment.id}`)).status, 403, "not the author");
  await member.ok("POST", `/tasks/${task.id}/comments`, { body: "Mine" });
  assert.equal((await t.owner.send("DELETE", `/comments/${comment.id}`)).status, 204);
  const detail = await t.viewer.ok("GET", `/tasks/${task.id}`);
  assert.deepEqual([detail.task.commentCount, detail.comments.map((c) => c.body)], [1, ["Mine"]]);
  const { events } = await t.viewer.ok("GET", `/boards/${t.board.id}?since=0`);
  const said = events.filter((e) => e.type.startsWith("comment")).map((e) => [e.type, e.id ?? e.comment.id, e.comment?.body]);
  assert.deepEqual(said.filter(([, id]) => id === comment.id), [["comment", comment.id, ""], ["comment-removed", comment.id, undefined]], "the text of a deleted comment is gone");
  assert.equal(said.filter(([, , body]) => body === "Mine").length, 1);
  assert.deepEqual([...new Set(detail.activity.map((a) => a.kind))].sort(), ["assignees", "checklist", "created", "description", "due", "labels", "priority", "title"]);

  task = (await member.ok("PATCH", `/tasks/${task.id}`, { version: 3, archived: true })).task;
  assert.equal((await member.send("POST", `/tasks/${task.id}/move`, { listId: t.done.id, afterId: null })).body.error.code, "TASK_ARCHIVED");
  assert.deepEqual((await member.ok("GET", `/boards/${t.board.id}/archive`)).tasks.map((x) => x.id), [task.id]);
  task = (await member.ok("PATCH", `/tasks/${task.id}`, { version: task.version, archived: false })).task;
  assert.deepEqual((await member.ok("GET", `/boards/${t.board.id}`)).tasks, [task]);

  await member.ok("DELETE", `/workspaces/${t.workspace.id}/labels/${label.id}`);
  const after = (await member.ok("GET", `/tasks/${task.id}`)).task;
  assert.deepEqual([after.labelIds, after.version], [[], task.version + 1]);
});

test("demo: private, believable and complete", async () => {
  const a = new Client(server), b = new Client(server);
  const one = await a.ok("POST", "/demo"), two = await b.ok("POST", "/demo");
  assert.equal(one.user.demo, true);
  assert.notEqual(one.workspaceId, two.workspaceId);
  const { members, boards, labels } = await a.ok("GET", `/workspaces/${one.workspaceId}`);
  assert.deepEqual([members.length, boards.length], [4, 2]);
  const people = new Set(members.map((m) => m.userId));
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  let count = 0;
  for (const { id } of boards) {
    const { tasks } = await a.ok("GET", `/boards/${id}`);
    count += tasks.length;
    for (const task of tasks) {
      assert.ok([task.createdBy, ...task.assigneeIds].every((x) => people.has(x)));
      assert.ok(task.labelIds.every((x) => labels.some((l) => l.id === x)));
      if (task.dueOn) assert.ok(Math.abs(Date.parse(task.dueOn) - today) <= 31 * 86_400_000);
    }
  }
  assert.ok(count >= 23 && count <= 28, `${count} tasks`);
  assert.equal((await b.send("GET", `/boards/${one.boardId}`)).status, 404);
  assert.equal((await a.send("POST", "/me/password", { current: "x", next: "long enough" })).body.error.code, "DEMO_ACCOUNT");
});
