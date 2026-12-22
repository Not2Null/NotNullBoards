import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { addTask, Client, join, overlap, person, team, testServer } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

const repeatable = () => ({ "X-Mutation-Id": randomUUID() });
const STARTER = [{ name: "للتنفيذ" }, { name: "قيد التنفيذ" }, { name: "مكتملة", finished: true }];
const problems = async (client, ...args) => {
  const res = await client.send(...args);
  assert.equal(res.status, 422, JSON.stringify(res.body));
  return res.body.error.problems;
};

test("a new board comes with its lists, once, or not at all", async () => {
  const t = await team(server);
  const path = `/workspaces/${t.workspace.id}/boards`;
  const id = repeatable();
  const answers = await Promise.all(Array.from({ length: 8 }, () => t.member.ok("POST", path, { name: "خطة", lists: STARTER }, id)));
  for (const a of answers) assert.deepEqual(a, answers[0], "copies of the request get the same board");
  const [{ board, lists }] = answers;
  assert.deepEqual(lists.map((l) => [l.name, l.finished, l.boardId]), STARTER.map((l) => [l.name, l.finished ?? false, board.id]));
  const seen = await t.viewer.ok("GET", `/boards/${board.id}`);
  assert.deepEqual([seen.lists, seen.board, seen.tasks], [lists, board, []]);
  await addTask(t.member, lists[2].id, "First");
  assert.equal((await t.member.ok("GET", `/boards/${board.id}?since=${seen.seq}`)).events.length, 1);
  await t.member.ok("POST", `/boards/${board.id}/lists`, { name: "Behind the others" });
  assert.equal((await t.member.ok("GET", `/boards/${board.id}`)).lists.at(-1).name, "Behind the others");

  assert.deepEqual((await t.member.ok("POST", path, { name: "Empty" })).lists, []);
  const boards = async () => (await t.owner.ok("GET", `/workspaces/${t.workspace.id}`)).boards.length;
  const count = await boards();
  assert.equal(count, 3);
  const bad = async (lists) => (await problems(t.member, "POST", path, { name: "Bad", lists })).lists;
  assert.deepEqual(await bad("To do"), { code: "LISTS_NOT_LIST", values: {} });
  assert.deepEqual(await bad([{ name: "A" }, {}]), { code: "EMPTY", values: { item: 1 } });
  assert.deepEqual(await bad([{ name: "A", finished: "yes" }]), { code: "NOT_BOOLEAN", values: { item: 0 } });
  assert.deepEqual(await bad([{ name: "A", finished: true }, { name: "B", finished: true }]), { code: "ONE_FINISHED_LIST", values: {} });
  assert.deepEqual(await bad(Array.from({ length: 21 }, () => ({ name: "A" }))), { code: "TOO_MANY", values: { max: 20 } });
  assert.equal((await t.viewer.send("POST", path, { name: "Bad", lists: STARTER })).status, 403);
  assert.equal(await boards(), count, "nothing was made by a refused request");
});

test("the first run makes workspace and board together, or none of them", async (ctx) => {
  const p = await person(server);
  const mine = async () => (await p.ok("GET", "/me")).workspaces;
  assert.deepEqual(await problems(p, "POST", "/workspaces", { name: "Team", lists: STARTER }), { boardName: { code: "EMPTY", values: {} } });
  assert.deepEqual(Object.keys(await problems(p, "POST", "/workspaces", { name: "", boardName: " ", lists: [{}] })), ["name", "boardName", "lists"]);

  // The database refuses the last step: everything before it is undone.
  const log = ctx.mock.method(console, "error", () => {});
  await server.sql("ALTER TABLE tickln.lists ADD CONSTRAINT test_only CHECK (name <> 'refused')");
  const body = { name: "Team", boardName: "Plan", lists: [{ name: "Fine" }, { name: "refused" }] };
  const id = repeatable();
  assert.equal((await p.send("POST", "/workspaces", body, id)).status, 500);
  await server.sql("ALTER TABLE tickln.lists DROP CONSTRAINT test_only");
  log.mock.restore();
  assert.deepEqual(await mine(), []);

  const answers = await Promise.all(Array.from({ length: 6 }, () => p.ok("POST", "/workspaces", body, id)));
  for (const a of answers) assert.deepEqual(a, answers[0]);
  const [{ workspace, board, lists }] = answers;
  assert.deepEqual(await mine(), [{ ...workspace, role: "owner" }]);
  assert.deepEqual([board.workspaceId, board.name, lists.map((l) => l.name)], [workspace.id, "Plan", ["Fine", "refused"]]);
  assert.deepEqual((await p.ok("GET", `/workspaces/${workspace.id}`)).boards, [board]);
  assert.deepEqual(Object.keys(await p.ok("POST", "/workspaces", { name: "Only a name" })), ["workspace"], "as before without a board");
});

test("one list at most is for finished work, also when two people choose at once", async () => {
  const t = await team(server);
  const set = (client, list, finished) => client.send("PATCH", `/lists/${list.id}`, { finished });
  const marked = async () => (await t.viewer.ok("GET", `/boards/${t.board.id}`)).lists.filter((l) => l.finished).map((l) => l.id);
  assert.deepEqual([t.list.finished, await marked()], [false, []], "a list called Done isn't marked by itself");
  assert.equal((await set(t.viewer, t.done, true)).status, 403);
  assert.equal((await set(t.member, t.done, true)).body.list.finished, true);
  const { seq } = await t.member.ok("GET", `/boards/${t.board.id}`);
  assert.equal((await set(t.member, t.done, true)).status, 200);
  await set(t.member, t.list, true);
  const { events } = await t.viewer.ok("GET", `/boards/${t.board.id}?since=${seq}`);
  assert.deepEqual(events.map((e) => [e.type, e.list.id, e.list.finished]), [["list", t.done.id, false], ["list", t.list.id, true]], "no event for no change, then one for each list");

  const third = (await t.member.ok("POST", `/boards/${t.board.id}/lists`, { name: "Third" })).list;
  const before = (await t.member.ok("GET", `/boards/${t.board.id}`)).lists;
  const { seq: from } = await t.member.ok("GET", `/boards/${t.board.id}`);
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => set(i % 2 ? t.owner : t.member, [t.list, t.done, third][i % 3], true)));
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);
  assert.equal((await marked()).length, 1);
  const replayed = new Map(before.map((l) => [l.id, l]));
  for (const e of (await t.member.ok("GET", `/boards/${t.board.id}?since=${from}`)).events) {
    replayed.set(e.list.id, e.list);
  }
  assert.deepEqual([...replayed.values()].filter((l) => l.finished).map((l) => l.id), await marked(), "events lead to the same mark");
  const [last] = await marked();
  await t.member.ok("PATCH", `/lists/${last}`, { finished: false });
  assert.deepEqual(await marked(), []);
});

test("existing boards get the mark only where the name leaves no doubt", async (ctx) => {
  const dir = new URL("../migrations/", import.meta.url);
  const boards = {
    plain: ["To do", "Done"], capitals: [" DONE ", "Later"], arabic: ["للتنفيذ", "مكتملة"], completed: ["Completed"],
    doubt: ["Done", "Finished"], other: ["Live", "Done this week", "Undone"], archived: ["To do", "-Done"], oneOpen: ["-Done", "Finished"],
  };
  const old = await testServer({
    // The database as it was before: the first three migrations and some boards.
    prepare: async (db) => {
      const files = (await readdir(dir)).filter((f) => f < "004").sort();
      await db.tx(async (q) => {
        await q.exec("CREATE SCHEMA tickln; CREATE TABLE tickln.migrations (name text PRIMARY KEY, ran_at timestamptz NOT NULL DEFAULT now())");
        for (const file of files) {
          await q.exec(await readFile(new URL(file, dir), "utf8"));
          await q("INSERT INTO tickln.migrations (name) VALUES ($1)", [file]);
        }
        const user = (await q("INSERT INTO tickln.users (name, email, color) VALUES ('O', 'o@old.example', '#2563eb') RETURNING id")).rows[0].id;
        const space = (await q("INSERT INTO tickln.workspaces (name) VALUES ('W') RETURNING id")).rows[0].id;
        await q("INSERT INTO tickln.members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [space, user]);
        for (const [name, lists] of Object.entries(boards)) {
          const board = (await q("INSERT INTO tickln.boards (workspace_id, name, seq) VALUES ($1, $2, 7) RETURNING id", [space, name])).rows[0].id;
          for (const [i, list] of lists.entries()) {
            await q("INSERT INTO tickln.lists (board_id, name, position, archived) VALUES ($1, $2, $3, $4)", [board, list.replace(/^-/, ""), `a${i}`, list.startsWith("-")]);
          }
        }
      });
    },
  });
  ctx.after(() => old.close());
  const marked = await old.sql("SELECT b.name AS board, l.name FROM tickln.lists l JOIN tickln.boards b ON b.id = l.board_id WHERE l.finished ORDER BY b.name");
  assert.deepEqual(marked.map((r) => [r.board, r.name]), [["arabic", "مكتملة"], ["capitals", " DONE "], ["completed", "Completed"], ["oneOpen", "Finished"], ["plain", "Done"]]);

  const events = await old.sql("SELECT b.name, b.seq AS board_seq, e.seq, e.payload FROM tickln.events e JOIN tickln.boards b ON b.id = e.board_id ORDER BY b.name");
  assert.deepEqual(events.map((e) => [e.name, e.board_seq, e.seq]), ["arabic", "capitals", "completed", "oneOpen", "plain"].map((n) => [n, 8, 8]), "screens that come back hear of it");
  const [user] = await old.sql("SELECT id FROM tickln.users");
  const list = events.at(-1).payload.list;
  assert.deepEqual(events.at(-1).payload, { seq: 8, boardId: list.boardId, mutationId: null, userId: user.id, type: "list", list });
  assert.deepEqual([Object.keys(list).sort(), list.name, list.finished], [["archived", "boardId", "finished", "id", "name", "position"], "Done", true]);
});

test("an invitation can lead to a board and falls back to the workspace", async () => {
  const t = await team(server, ["admin", "member"]);
  const w = `/workspaces/${t.workspace.id}`;
  const other = await team(server, []);
  const invite = async (boardId, by = t.admin) => (await by.ok("POST", `${w}/invites`, { role: "viewer", boardId })).invite;
  const preview = (token) => new Client(server).ok("POST", "/invites/preview", { token });
  const { id, token, expiresAt } = await invite(t.board.id);
  assert.deepEqual(await preview(token), { inviterName: "admin", workspaceName: "Team", boardName: "Board", role: "viewer", expiresAt }, "names only, no ids");
  assert.equal((await t.owner.ok("GET", `${w}/invites`)).invites.find((i) => i.id === id).boardId, t.board.id);

  for (const boardId of [other.board.id, randomUUID()]) {
    assert.deepEqual(await problems(t.owner, "POST", `${w}/invites`, { role: "viewer", boardId }), { boardId: { code: "BOARD_NOT_HERE", values: {} } });
  }
  assert.deepEqual((await problems(t.owner, "POST", `${w}/invites`, { role: "viewer", boardId: "x" })).boardId.code, "BAD_ID");
  assert.equal((await t.admin.send("POST", `${w}/invites`, { role: "admin", boardId: t.board.id })).status, 403, "the role rules stay");

  const guest = await person(server, "Guest");
  assert.deepEqual(await guest.ok("POST", "/invites/join", { token }), { workspaceId: t.workspace.id, boardId: t.board.id });
  assert.equal((await guest.ok("GET", `/boards/${t.board.id}`)).board.name, "Board");

  // Archived: the link still works, for the workspace.
  await t.owner.ok("PATCH", `/boards/${t.board.id}`, { archived: true });
  assert.equal((await preview(token)).boardName, null);
  assert.deepEqual(await (await person(server)).ok("POST", "/invites/join", { token }), { workspaceId: t.workspace.id, boardId: null });
  assert.deepEqual((await problems(t.owner, "POST", `${w}/invites`, { role: "viewer", boardId: t.board.id })).boardId.code, "BOARD_NOT_HERE");
  await t.owner.ok("PATCH", `/boards/${t.board.id}`, { archived: false });
  assert.equal((await preview(token)).boardName, "Board");

  // Deleted: the same.
  const { board } = await t.owner.ok("POST", `${w}/boards`, { name: "Short life" });
  const second = await invite(board.id);
  await server.sql("DELETE FROM tickln.boards WHERE id = $1", [board.id]);
  assert.equal((await preview(second.token)).boardName, null);
  assert.deepEqual(await (await person(server)).ok("POST", "/invites/join", { token: second.token }), { workspaceId: t.workspace.id, boardId: null });
  assert.equal((await preview((await invite(null)).token)).boardName, null);
});

test("a link that is withdrawn while somebody opens it: whoever was first decides", async () => {
  const t = await team(server, []);
  const w = `/workspaces/${t.workspace.id}`;
  for (let round = 0; round < 6; round++) {
    const guest = await person(server, "Guest");
    const { invite } = await t.owner.ok("POST", `${w}/invites`, { role: "member", boardId: t.board.id });
    const accept = () => guest.send("POST", "/invites/join", { token: invite.token });
    const withdraw = () => t.owner.send("DELETE", `${w}/invites/${invite.id}`);
    const acceptFirst = round % 2 === 1;
    const results = await overlap(server, "workspaces", t.workspace.id, acceptFirst ? [accept, withdraw] : [withdraw, accept], 60);
    const [accepted, withdrawn] = acceptFirst ? results : results.toReversed();
    assert.equal(withdrawn.status, 204);
    const isMember = (await t.owner.ok("GET", w)).members.some((m) => m.userId === guest.user.id);
    // PostgreSQL serves them in the order in which they lined up. With PGlite they can swap on the way there, so only the outcome has to agree.
    const wasFirst = server.db.kind === "postgres" ? acceptFirst : accepted.status === 200;
    if (wasFirst) assert.deepEqual([accepted.status, isMember, accepted.body.boardId], [200, true, t.board.id]);
    else assert.deepEqual([accepted.status, isMember, accepted.body.error?.code], [404, false, "INVITE_INVALID"], "a withdrawn link lets nobody in, even if they opened it before");
    assert.equal((await (await person(server)).send("POST", "/invites/join", { token: invite.token })).status, 404, "nobody after that");
  }
});

test("a move says where the task was, which is all that undo needs", async () => {
  const t = await team(server);
  const [a, b, c, d] = [await addTask(t.member, t.list.id, "a"), await addTask(t.member, t.list.id, "b"), await addTask(t.member, t.list.id, "c"), await addTask(t.member, t.list.id, "d")];
  const move = (id, listId, afterId) => t.member.ok("POST", `/tasks/${id}/move`, { listId, afterId });
  const order = async () => (await t.member.ok("GET", `/boards/${t.board.id}`)).tasks.filter((x) => x.listId === t.list.id).map((x) => x.title).join("");
  for (const [task, afterId, beforeId] of [[a, null, b.id], [b, a.id, c.id], [d, c.id, null]]) {
    const { from } = await move(task.id, t.done.id, null);
    assert.deepEqual(from, { listId: t.list.id, afterId, beforeId });
    await move(task.id, from.listId, from.afterId);
    assert.equal(await order(), "abcd");
  }
  assert.deepEqual((await move(b.id, t.list.id, a.id)).from, { listId: t.list.id, afterId: a.id, beforeId: c.id }, "also when nothing moved");
  await t.member.ok("PATCH", `/tasks/${b.id}`, { version: (await t.member.ok("GET", `/tasks/${b.id}`)).task.version, archived: true });
  assert.deepEqual((await move(c.id, t.list.id, null)).from, { listId: t.list.id, afterId: a.id, beforeId: d.id }, "archived neighbours are skipped");
});

test("two moves of one task at once: each hears the true place before it", async () => {
  const t = await team(server);
  const { list: third } = await t.member.ok("POST", `/boards/${t.board.id}/lists`, { name: "Third" });
  const task = await addTask(t.member, t.list.id, "Wanted");
  const [one, two] = await overlap(server, "boards", t.board.id, [
    () => t.owner.ok("POST", `/tasks/${task.id}/move`, { listId: t.done.id, afterId: null }),
    () => t.member.ok("POST", `/tasks/${task.id}/move`, { listId: third.id, afterId: null })]);
  const [first, last] = one.task.version < two.task.version ? [one, two] : [two, one];
  assert.deepEqual([first.from.listId, last.from.listId], [t.list.id, first.task.listId]);
  assert.equal((await t.viewer.ok("GET", `/tasks/${task.id}`)).task.listId, last.task.listId);
});

test("my tasks: from every workspace, open ones only, in the order of the groups", async () => {
  const me = await person(server, "Me");
  const spaces = [];
  for (const name of ["One", "Two"]) {
    const { workspace, board, lists } = await me.ok("POST", "/workspaces", { name, boardName: `Board ${name}`, lists: [{ name: "To do" }, { name: "Shipped", finished: true }, { name: "Later" }] });
    spaces.push({ workspace, board, lists });
  }
  const add = async ({ lists }, title, change = {}, list = 0) => {
    const task = await addTask(me, lists[list].id, title);
    return (await me.ok("PATCH", `/tasks/${task.id}`, { version: 1, assigneeIds: [me.user.id], ...change })).task;
  };
  const [one, two] = spaces;
  await add(one, "no date, urgent", { priority: "urgent" });
  await add(two, "no date");
  await add(two, "soon, low", { dueOn: "2027-01-02", priority: "low" });
  await add(one, "soon, high", { dueOn: "2027-01-02", priority: "high" });
  await add(one, "old", { dueOn: "2020-01-01" });
  await add(one, "finished", { dueOn: "2020-01-01" }, 1);
  await add(two, "archived", { archived: true });
  await add(two, "in an archived list", {}, 2);
  await me.ok("PATCH", `/lists/${two.lists[2].id}`, { archived: true });
  await addTask(me, one.lists[0].id, "nobody's");
  const { board: closed, lists } = await me.ok("POST", `/workspaces/${one.workspace.id}/boards`, { name: "Closed", lists: [{ name: "A" }] });
  await add({ lists }, "on an archived board");
  await me.ok("PATCH", `/boards/${closed.id}`, { archived: true });

  const all = await me.ok("GET", "/me/tasks");
  assert.deepEqual([all.tasks.map((x) => x.title), all.next], [["old", "soon, high", "soon, low", "no date, urgent", "no date"], null]);
  const { id, number } = all.tasks[1];
  assert.deepEqual(all.tasks[1], { id, number, title: "soon, high", priority: "high", dueOn: "2027-01-02",
    workspace: one.workspace, board: { id: one.board.id, name: "Board One" }, list: { id: one.lists[0].id, name: "To do" } });

  const paged = [];
  let after = "";
  do {
    const page = await me.ok("GET", `/me/tasks?limit=2${after && `&after=${after}`}`);
    assert.ok(page.tasks.length <= 2);
    paged.push(...page.tasks);
    after = page.next;
  } while (after);
  assert.deepEqual(paged, all.tasks, "pages join without a hole or a double");
  for (const bad of ["x", "none_9_x", `2027-02-31_1_${id}`, `none_1_${id}_1`]) {
    assert.deepEqual(await problems(me, "GET", `/me/tasks?after=${bad}`), { after: { code: "BAD_CURSOR", values: {} } });
  }

  // Finishing work and losing access both take tasks off the list.
  await me.ok("POST", `/tasks/${all.tasks[0].id}/move`, { listId: one.lists[1].id, afterId: null });
  const boss = await join(server, me, two.workspace.id, "admin");
  await me.ok("PATCH", `/workspaces/${two.workspace.id}/members/${boss.user.id}`, { role: "owner" });
  await boss.ok("DELETE", `/workspaces/${two.workspace.id}/members/${me.user.id}`);
  assert.deepEqual((await me.ok("GET", "/me/tasks")).tasks.map((x) => x.title), ["soon, high", "no date, urgent"]);
  await server.sql("UPDATE tickln.workspaces SET expires_at = now() WHERE id = $1", [one.workspace.id]);
  assert.deepEqual((await me.ok("GET", "/me/tasks")).tasks, []);
});

test("history: every kind has the values that a sentence needs", async () => {
  const t = await team(server);
  const { label } = await t.member.ok("POST", `/workspaces/${t.workspace.id}/labels`, { name: "Bug", color: "red" });
  const task = await addTask(t.member, t.list.id, "T");
  const { task: edited } = await t.member.ok("PATCH", `/tasks/${task.id}`, { version: 1, title: "U", description: "x", priority: "high", dueOn: "2027-01-02",
    assigneeIds: [t.viewer.user.id], labelIds: [label.id], checklist: [{ id: "a", text: "x", done: true }] });
  await t.member.ok("POST", `/tasks/${task.id}/move`, { listId: t.done.id, afterId: null });
  await t.member.ok("PATCH", `/tasks/${task.id}`, { version: edited.version + 1, archived: true });
  await t.member.ok("PATCH", `/tasks/${task.id}`, { version: edited.version + 2, archived: false });
  await t.member.ok("PATCH", `/lists/${t.list.id}`, { name: "Renamed" });
  await t.member.ok("DELETE", `/workspaces/${t.workspace.id}/labels/${label.id}`);
  const { activity } = await t.viewer.ok("GET", `/tasks/${task.id}`);
  assert.deepEqual(Object.fromEntries(activity.map((a) => [a.kind, a.data])), {
    created: { listId: t.list.id, listName: "To do" }, title: { from: "T", to: "U" }, description: {}, priority: { from: "none", to: "high" },
    due: { from: null, to: "2027-01-02" }, assignees: { added: [t.viewer.user.id], removed: [] }, labels: { added: [label.id], removed: [], names: { [label.id]: "Bug" } },
    checklist: { done: 1, total: 1 }, moved: { from: t.list.id, to: t.done.id, fromName: "To do", toName: "Done" }, archived: {}, restored: {} });
  const docs = (await readFile(new URL("../../docs/API.md", import.meta.url), "utf8")).split("## History")[1].split("\n## ")[0];
  for (const { kind } of activity) assert.ok(docs.includes(`\`${kind}\``), kind);
});
