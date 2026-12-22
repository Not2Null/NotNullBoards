import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { addTask, Client, join, overlap, person, team, testServer, until } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

const at = (p) => `@[${p.user.id}]`;
const news = async (p) => (await p.ok("GET", "/updates")).updates.map((u) => [u.kind, u.task.title, u.comment?.excerpt ?? null]);
const say = async (p, task, body, headers) => (await p.ok("POST", `/tasks/${task.id}/comments`, { body }, headers)).comment;
const change = async (p, task, input) => {
  const { version } = (await p.ok("GET", `/tasks/${task.id}`)).task;
  return (await p.ok("PATCH", `/tasks/${task.id}`, { version, ...input })).task;
};

test("who gets an update: assigned, mentioned, comments on my tasks, never for my own doing", async () => {
  const t = await team(server, ["member", "admin", "viewer"]);
  const { owner, member, admin, viewer } = t;
  const task = await addTask(owner, t.list.id, "T");
  await change(owner, task, { assigneeIds: [owner.user.id, member.user.id] });
  assert.deepEqual(await news(member), [["assigned", "T", null]]);
  assert.deepEqual(await news(owner), [], "not for assigning myself");
  await change(owner, task, { title: "T2", assigneeIds: [owner.user.id, member.user.id, viewer.user.id] });
  assert.deepEqual([(await news(member)).length, await news(viewer)], [1, [["assigned", "T2", null]]], "only the new person");

  const first = await say(admin, task, "Hello");
  assert.deepEqual((await news(member))[0], ["commented", "T2", "Hello"]);
  assert.deepEqual(await news(admin), []);
  await say(member, task, `Look ${at(admin)} and ${at(admin)}, and ${at(member)}`);
  assert.deepEqual((await news(admin)).length, 1, "a mention replaces the update for the same comment");
  assert.equal((await news(admin))[0][0], "mentioned");
  assert.equal((await news(member)).length, 2, "not for mentioning myself");
  assert.equal((await news(owner)).length, 2);

  // Ordinary text is never a mention.
  await say(owner, await addTask(owner, t.list.id, "Other"), `@admin admin@test.example @[admin] @${admin.user.id} [${admin.user.id}] @[${admin.user.id.toUpperCase()}]`);
  assert.equal((await news(admin)).length, 1);

  const page = await viewer.ok("GET", "/updates?limit=2");
  assert.deepEqual([page.unread, page.updates.length, page.updates.every((u) => !u.read)], [3, 2, true]);
  const [newest] = page.updates;
  assert.deepEqual({ ...newest, id: "", createdAt: "" }, {
    id: "", kind: "commented", read: false, createdAt: "", actorId: member.user.id, workspace: t.workspace, board: { id: t.board.id, name: "Board", archived: false },
    task: { id: task.id, number: 1, title: "T2", archived: false }, comment: { id: newest.comment.id, excerpt: `Look ${at(admin)} and ${at(admin)}, and ${at(member)}` } });
  assert.deepEqual(page.people.map((p) => [p.userId, p.name]).sort(), [[admin.user.id, "admin"], [member.user.id, "member"]].sort());
  const rest = await viewer.ok("GET", `/updates?limit=2&after=${page.next}`);
  assert.deepEqual([rest.updates.map((u) => u.kind), rest.next], [["assigned"], null]);
  assert.equal((await viewer.send("GET", "/updates?after=x")).body.error.problems.after.code, "BAD_CURSOR");

  // A deleted comment takes its updates along.
  assert.equal((await viewer.ok("GET", "/updates")).updates.at(-2).comment.id, first.id);
  await admin.ok("DELETE", `/comments/${first.id}`);
  assert.deepEqual((await news(viewer)).map(([kind]) => kind), ["commented", "assigned"]);
  assert.equal((await viewer.ok("GET", "/updates")).unread, 2);
});

test("a mention in a description counts once, whatever is edited around it", async () => {
  const t = await team(server, ["member", "admin", "viewer"]);
  const task = await addTask(t.owner, t.list.id, "T");
  await change(t.owner, task, { description: `Ask ${at(t.member)}` });
  assert.deepEqual(await news(t.member), [["mentioned", "T", null]]);
  await change(t.admin, task, { description: `Please ask ${at(t.member)} or ${at(t.viewer)}` });
  await change(t.admin, task, { description: "Nobody" });
  await change(t.owner, task, { description: `Ask ${at(t.member)} again` });
  assert.deepEqual([(await news(t.member)).length, (await news(t.viewer)).length], [1, 1]);

  // Somebody who left stays readable and may stay in the text, but can't be mentioned anew.
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  await change(t.owner, task, { description: `Asked ${at(t.member)} before` });
  assert.deepEqual((await t.owner.ok("GET", `/workspaces/${t.workspace.id}`)).formerMembers.map((m) => m.name), ["member"], "the name for the mention is there");
  const stranger = await person(server, "Stranger");
  for (const who of [t.member, stranger, { user: { id: randomUUID() } }]) {
    const res = await t.owner.send("POST", `/tasks/${task.id}/comments`, { body: `Hi ${at(who)} ${at(t.viewer)}` });
    assert.deepEqual([res.status, res.body.error.problems], [422, { body: { code: "MENTION_NOT_A_MEMBER", values: { userIds: [who.user.id] } } }]);
  }
  const { version } = (await t.owner.ok("GET", `/tasks/${task.id}`)).task;
  assert.equal((await t.owner.send("PATCH", `/tasks/${task.id}`, { version, description: at(stranger) })).body.error.problems.description.code, "MENTION_NOT_A_MEMBER");
  assert.deepEqual([await news(stranger), await news(t.member), (await news(t.viewer)).length], [[], [], 1]);
});

test("long comments are cut before a mention, never through it", async () => {
  const t = await team(server);
  const task = await addTask(t.owner, t.list.id, "T");
  for (const pad of [240, 260, 278, 279]) {
    await say(t.owner, task, `${"x".repeat(pad)}${at(t.member)} end`);
    const [{ comment: { excerpt } }] = (await t.member.ok("GET", "/updates")).updates;
    assert.equal(excerpt, pad === 240 ? `${"x".repeat(240)}${at(t.member)} …` : `${"x".repeat(pad)}…`);
  }
});

test("a repeated request writes no second update, also when the copies arrive together", async () => {
  const t = await team(server);
  const task = await addTask(t.owner, t.list.id, "T");
  const id = () => ({ "X-Mutation-Id": randomUUID() });
  const [a, b] = [id(), id()];
  await Promise.all(Array.from({ length: 6 }, () => say(t.owner, task, `Hi ${at(t.member)}`, a)));
  await Promise.all(Array.from({ length: 6 }, () => t.owner.ok("PATCH", `/tasks/${task.id}`, { version: 1, assigneeIds: [t.member.user.id] }, b)));
  assert.deepEqual((await news(t.member)).map(([kind]) => kind), ["assigned", "mentioned"]);
  // Taking the person off again before they read it takes the update back.
  await change(t.owner, task, { assigneeIds: [] });
  await change(t.owner, task, { assigneeIds: [t.member.user.id] });
  assert.deepEqual((await news(t.member)).map(([kind]) => kind), ["assigned", "mentioned"]);
});

test("reading: one task, up to what was on the screen, everything", async () => {
  const t = await team(server);
  const [one, two] = [await addTask(t.owner, t.list.id, "One"), await addTask(t.owner, t.list.id, "Two")];
  for (const task of [one, two, one]) await say(t.owner, task, at(t.member));
  const seen = await t.member.ok("GET", "/updates");
  await say(t.owner, two, `${at(t.member)} just now`);
  const read = (body, p = t.member) => p.ok("POST", "/updates/read", body);
  assert.deepEqual(await read({ taskId: one.id }, t.viewer), { unread: 0 }, "only my own");
  assert.deepEqual(await read({ taskId: one.id }), { unread: 2 });
  assert.deepEqual((await t.member.ok("GET", "/updates")).updates.map((u) => [u.task.title, u.read]), [["Two", false], ["One", true], ["Two", false], ["One", true]]);
  assert.deepEqual(await read({ all: true, upTo: seen.updates[0].id }), { unread: 1 }, "what arrived meanwhile stays unread");
  assert.deepEqual(await read({ all: true }), { unread: 0 });
  assert.deepEqual(await read({ all: true }), { unread: 0 });
  for (const [body, field, code] of [[{}, "body", "NOTHING_TO_CHANGE"], [{ all: false }, "body", "NOTHING_CHOSEN"], [{ upTo: "5" }, "body", "NOTHING_CHOSEN"], [{ all: true, upTo: "x" }, "upTo", "BAD_CURSOR"]]) {
    assert.equal((await t.member.send("POST", "/updates/read", body)).body.error.problems[field].code, code);
  }
});

test("live: the number reaches all devices of that person and nobody else", async (ctx) => {
  const t = await team(server);
  const phone = new Client(server);
  await phone.ok("POST", "/auth/login", { email: t.member.user.email, password: "correct horse" });
  const sockets = await Promise.all([t.member, phone, t.viewer].map((p) => p.socket()));
  ctx.after(() => sockets.forEach((s) => s.close()));
  const heard = sockets.map((s) => {
    const numbers = [];
    s.on("updates", (m) => numbers.push(m));
    return numbers;
  });
  const both = (unread) => until(() => heard.slice(0, 2).every((n) => n.at(-1)?.unread === unread), `both devices to show ${unread}`);
  const task = await addTask(t.owner, t.list.id, "T");
  const comment = await say(t.owner, task, `Hi ${at(t.member)}`);
  await both(1);
  assert.deepEqual(heard[0], [{ unread: 1 }]);
  await Promise.all(Array.from({ length: 10 }, (_, i) => say(t.owner, task, `${i} ${at(t.member)}`)));
  await both(11);
  await t.owner.ok("DELETE", `/comments/${comment.id}`);
  await both(10);
  await phone.ok("POST", "/updates/read", { all: true });
  await both(0);
  await say(t.owner, task, `Once more ${at(t.member)}`);
  await both(1);
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  await both(0);
  assert.deepEqual(heard[2], [], "the viewer heard nothing");
});

test("updates go with access and don't come back; a deleted workspace takes them along", async (ctx) => {
  const t = await team(server);
  const task = await addTask(t.owner, t.list.id, "T");
  const other = await team(server, []);
  await say(t.owner, task, at(t.member));
  const { invite } = await other.owner.ok("POST", `/workspaces/${other.workspace.id}/invites`, { role: "member" });
  await t.member.ok("POST", "/invites/join", { token: invite.token });
  await say(other.owner, await addTask(other.owner, other.list.id, "Elsewhere"), at(t.member));
  assert.equal((await news(t.member)).length, 2);
  await t.member.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  assert.deepEqual((await news(t.member)).map(([, title]) => title), ["Elsewhere"], "leaving one workspace keeps the others");
  const again = (await t.owner.ok("POST", `/workspaces/${t.workspace.id}/invites`, { role: "member" })).invite;
  await t.member.ok("POST", "/invites/join", { token: again.token });
  assert.equal((await news(t.member)).length, 1);

  const socket = await t.member.socket();
  ctx.after(() => socket.close());
  const numbers = [];
  socket.on("updates", (m) => numbers.push(m.unread));
  await say(t.owner, task, at(t.member));
  await until(() => numbers.at(-1) === 2);
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}`);
  await until(() => numbers.at(-1) === 1);
  await server.sql("UPDATE tickln.workspaces SET expires_at = now() WHERE id = $1", [other.workspace.id]);
  assert.deepEqual(await t.member.ok("GET", "/updates"), { updates: [], people: [], unread: 0, next: null }, "a workspace that has run out is closed here too");
});

test("somebody is removed while others mention and assign them: no update is left, no change is half done", async () => {
  const t = await team(server, ["admin"]);
  const w = `/workspaces/${t.workspace.id}`;
  for (let round = 0; round < 4; round++) {
    const target = await join(server, t.owner, t.workspace.id, "member");
    const tasks = [await addTask(t.owner, t.list.id, "A"), await addTask(t.owner, t.list.id, "B")];
    const { board, lists } = await t.owner.ok("POST", `${w}/boards`, { name: "Second", lists: [{ name: "L" }] });
    tasks.push(await addTask(t.owner, lists[0].id, "C"));
    const remove = () => t.owner.send("DELETE", `${w}/members/${target.user.id}`);
    const changes = tasks.flatMap((task) => [
      () => t.admin.send("POST", `/tasks/${task.id}/comments`, { body: `Hi ${at(target)}` }),
      () => t.admin.send("PATCH", `/tasks/${task.id}`, { version: 1, assigneeIds: [target.user.id], description: at(target) })]);
    const started = Date.now();
    const results = await overlap(server, "boards", round % 2 ? board.id : t.board.id, round < 2 ? [remove, ...changes] : [...changes, remove]);
    assert.ok(Date.now() - started < 900, "nobody waits for a deadlock to be broken");
    const removed = results.at(round < 2 ? 0 : -1);
    assert.equal(removed.status, 204);
    for (const r of results.filter((r) => r !== removed)) assert.ok(r.status === 200 || (r.status === 422 && r.body.error.code === "VALIDATION"), JSON.stringify(r.body));
    assert.deepEqual(await server.sql("SELECT id FROM tickln.updates WHERE user_id = $1", [target.user.id]), []);
    assert.deepEqual(await server.sql("SELECT task_id FROM tickln.task_assignees WHERE user_id = $1", [target.user.id]), []);
    for (const id of [t.board.id, board.id]) {
      const { seq, events } = await t.owner.ok("GET", `/boards/${id}?since=0`);
      assert.deepEqual(events.map((e) => e.seq), Array.from({ length: seq }, (_, i) => i + 1));
    }
  }
});

test("a sample has updates from its invented people, and they go with it", async () => {
  const demo = new Client(server);
  const { workspaceId, user } = await demo.ok("POST", "/demo");
  const { updates, unread, people } = await demo.ok("GET", "/updates");
  assert.deepEqual([...new Set(updates.map((u) => u.kind))].sort(), ["assigned", "commented", "mentioned"]);
  assert.ok(unread > 0 && unread < updates.length, "some are read");
  assert.ok(updates.every((u, i) => u.actorId !== user.id && (!i || u.createdAt <= updates[i - 1].createdAt)));
  assert.ok(updates.every((u) => people.some((p) => p.userId === u.actorId)));
  const { boards } = await demo.ok("GET", `/workspaces/${workspaceId}`);
  for (const { id } of boards) assert.equal((await demo.ok("GET", `/boards/${id}`)).lists.findIndex((l) => l.finished), id === boards[0].id ? 3 : 3);
  const { tasks } = await demo.ok("GET", "/me/tasks");
  assert.ok(tasks.length >= 3 && tasks.every((x) => !["Done", "Live"].includes(x.list.name)));
  // The sample tells the same story as the app: each update belongs to a task that is mine, that I wrote on, or that names me.
  for (const u of updates) {
    const { task, comments } = await demo.ok("GET", `/tasks/${u.task.id}`);
    const said = comments.find((c) => c.id === u.comment?.id);
    if (u.kind === "assigned") assert.ok(task.assigneeIds.includes(user.id));
    if (u.kind === "mentioned") assert.ok(said.body.includes(`@[${user.id}]`));
    if (u.kind === "commented") assert.ok(task.assigneeIds.includes(user.id) || comments.some((c) => c.userId === user.id && c.createdAt < said.createdAt));
  }

  await server.sql("UPDATE tickln.workspaces SET expires_at = now() WHERE id = $1", [workspaceId]);
  await server.sql("UPDATE tickln.users SET expires_at = now() WHERE id IN (SELECT user_id FROM tickln.members WHERE workspace_id = $1)", [workspaceId]);
  await server.cleanUp();
  assert.deepEqual(await server.sql("SELECT id FROM tickln.updates WHERE user_id = $1", [user.id]), []);
  assert.equal((await demo.send("GET", "/updates")).status, 401);
});
