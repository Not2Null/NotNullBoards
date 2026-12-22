import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { addTask, Client, overlap, team, testServer, until } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

const at = (p) => `@[${p.user.id}]`;
const say = async (p, task, body) => (await p.ok("POST", `/tasks/${task.id}/comments`, { body })).comment;
const edit = (p, comment, body, version = comment.version, headers) => p.send("PATCH", `/comments/${comment.id}`, { version, body }, headers);
const start = async (roles) => {
  const t = await team(server, roles);
  return { ...t, task: await addTask(t.owner, t.list.id, "T") };
};
const eventsOf = async (t) => {
  const { seq, events } = await t.owner.ok("GET", `/boards/${t.board.id}?since=0`);
  assert.deepEqual(events.map((e) => e.seq), Array.from({ length: seq }, (_, i) => i + 1), "no hole in the numbers");
  return events.filter((e) => e.type.startsWith("comment"));
};

test("the author changes a comment; the version guards it and the time is kept", async () => {
  const t = await start();
  const first = await say(t.member, t.task, "One");
  assert.deepEqual([first.version, first.editedAt], [1, null]);
  const { body: { comment } } = await edit(t.member, first, "  Two ");
  assert.deepEqual({ ...comment, editedAt: "" }, { ...first, body: "Two", version: 2, editedAt: "" });
  assert.ok(comment.editedAt > first.createdAt);
  assert.deepEqual((await t.viewer.ok("GET", `/tasks/${t.task.id}`)).comments, [comment]);

  const stale = (await edit(t.member, first, "From an old screen")).body.error;
  assert.deepEqual([stale.code, stale.reason, stale.current], ["COMMENT_STALE", "COMMENT_STALE", comment]);
  assert.equal((await edit(t.member, comment, "x", 9)).status, 409, "a version from the future");
  assert.deepEqual((await edit(t.member, first, "Two")).body, { comment }, "the text that is there already is no conflict and no change");
  assert.equal((await eventsOf(t)).length, 2);
  for (const [version, body, field, code] of [[2, " ", "body", "EMPTY"], [2, "x".repeat(5001), "body", "TOO_LONG"], [null, "x", "version", "VERSION_MISSING"]]) {
    assert.equal((await edit(t.member, comment, body, version)).body.error.problems[field].code, code);
  }
});

test("nobody else may change it, not even an owner, and not an author who may only read now", async () => {
  const t = await start(["member", "admin"]);
  const comment = await say(t.member, t.task, "Mine");
  for (const p of [t.owner, t.admin]) {
    const { status, body } = await edit(p, comment, "Yours");
    assert.deepEqual([status, body.error.code, body.error.reason], [403, "FORBIDDEN", "ONLY_AUTHOR_EDITS_COMMENT"]);
  }
  const role = (name) => t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`, { role: name });
  await role("viewer");
  assert.equal((await edit(t.member, comment, "x")).body.error.reason, "VIEWER_READ_ONLY");
  await role("member");
  await t.owner.ok("PATCH", `/boards/${t.board.id}`, { archived: true });
  assert.equal((await edit(t.member, comment, "x")).body.error.code, "BOARD_ARCHIVED");
  await t.owner.ok("PATCH", `/boards/${t.board.id}`, { archived: false });
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  assert.equal((await edit(t.member, comment, "x")).status, 404);
  assert.deepEqual((await t.owner.ok("GET", `/tasks/${t.task.id}`)).comments, [comment]);
});

test("two devices at once: one is saved, the other is told; copies of one request count once", async () => {
  const t = await start();
  const phone = new Client(server);
  await phone.ok("POST", "/auth/login", { email: t.member.user.email, password: "correct horse" });
  const comment = await say(t.member, t.task, "Start");
  const both = await overlap(server, "boards", t.board.id, [() => edit(t.member, comment, "Laptop"), () => edit(phone, comment, "Phone")]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const saved = both.find((r) => r.status === 200).body.comment;
  assert.deepEqual(both.find((r) => r.status === 409).body.error.current, saved);

  const id = { "X-Mutation-Id": randomUUID() };
  const copies = await Promise.all(Array.from({ length: 6 }, () => edit(t.member, saved, "Once", saved.version, id)));
  for (const r of copies) assert.deepEqual([r.status, r.body.comment.version], [200, 3]);
  assert.equal((await eventsOf(t)).length, 3);
});

test("events: open screens get the new text, stored older ones lose theirs, also when it is deleted later", async (ctx) => {
  const t = await start();
  const socket = await t.viewer.socket();
  ctx.after(() => socket.close());
  const heard = [];
  socket.on("event", (e) => heard.push(e));
  await socket.emitWithAck("board:join", { boardId: t.board.id });
  const comment = await say(t.member, t.task, "Secret one");
  await say(t.member, t.task, "Another");
  await until(() => heard.length === 2);
  const id = { "X-Mutation-Id": randomUUID() };
  const second = (await edit(t.member, comment, "Secret two", 1, id)).body.comment;
  await until(() => heard.length === 3);
  const { seq } = heard[1];
  assert.deepEqual(heard[2], { seq: seq + 1, boardId: t.board.id, mutationId: id["X-Mutation-Id"], userId: t.member.user.id, type: "comment", comment: second, commentCount: 2 });
  await edit(t.member, second, "Final");
  const texts = async () => (await eventsOf(t)).map((e) => [e.type, e.comment?.version, e.comment?.body]);
  assert.deepEqual(await texts(), [["comment", 1, ""], ["comment", 1, "Another"], ["comment", 2, ""], ["comment", 3, "Final"]]);
  await t.member.ok("DELETE", `/comments/${comment.id}`);
  assert.deepEqual(await texts(), [["comment", 1, ""], ["comment", 1, "Another"], ["comment", 2, ""], ["comment", 3, ""], ["comment-removed", undefined, undefined]]);
});

test("an edit and a deletion at once leave no text behind", async () => {
  const t = await start();
  for (const deleteFirst of [true, false, true, false]) {
    const comment = await say(t.member, t.task, "Start");
    const change = () => edit(t.member, comment, "Changed");
    const remove = () => t.owner.send("DELETE", `/comments/${comment.id}`);
    const results = await overlap(server, "boards", t.board.id, deleteFirst ? [remove, change] : [change, remove], 40);
    const [changed, removed] = deleteFirst ? results.toReversed() : results;
    assert.equal(removed.status, 204);
    assert.ok([200, 404].includes(changed.status), `${changed.status}`);
    if (server.db.kind === "postgres") assert.equal(changed.status, deleteFirst ? 404 : 200);
    assert.deepEqual((await eventsOf(t)).filter((e) => e.comment?.body), []);
  }
});

test("only people who are newly mentioned get an update", async () => {
  const t = await start(["member", "admin", "viewer"]);
  const news = async (p) => (await p.ok("GET", "/updates")).updates.map((u) => [u.kind, u.read, u.comment.excerpt]);
  await say(t.admin, t.task, "I follow this");
  const comment = await say(t.owner, t.task, `Hi ${at(t.member)}`);
  await t.member.ok("POST", "/updates/read", { all: true });
  await t.admin.ok("POST", "/updates/read", { all: true });
  assert.deepEqual([(await news(t.admin))[0][0], await news(t.viewer)], ["commented", []]);

  const text = `Hi ${at(t.member)}, ${at(t.viewer)}, ${at(t.admin)} and ${at(t.owner)}`;
  let version = (await edit(t.owner, comment, text)).body.comment.version;
  assert.deepEqual(await news(t.member), [["mentioned", true, text]], "mentioned before: still read, no second one");
  assert.deepEqual(await news(t.viewer), [["mentioned", false, text]]);
  assert.deepEqual(await news(t.admin), [["mentioned", false, text]], "takes the place of the one for the comment");
  assert.deepEqual((await news(t.owner)).map(([kind]) => kind), [], "not for mentioning myself");
  for (const body of ["Nobody", `Back: ${at(t.member)} ${at(t.viewer)}`]) version = (await edit(t.owner, comment, body, version)).body.comment.version;
  assert.deepEqual([(await news(t.member)).length, (await news(t.viewer)).length], [1, 1], "taken out and put back is not new");

  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  const kept = await edit(t.owner, comment, `Still ${at(t.member)}`, version);
  assert.equal(kept.status, 200, "somebody who left may stay in the text");
  const other = await team(server, []);
  assert.deepEqual((await edit(t.owner, comment, at(other.owner), version + 1)).body.error.problems, { body: { code: "MENTION_NOT_A_MEMBER", values: { userIds: [other.owner.user.id] } } });
});
