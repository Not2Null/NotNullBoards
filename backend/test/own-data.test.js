import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { copyOldData } from "../src/migrate.js";
import { deviceOf } from "../src/session.js";
import { addTask, Client, join, overlap, person, team, testServer, until } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());
const PASSWORD = "correct horse";
const removeAs = (p, shown, password = PASSWORD) => {
  const of = (fate) => shown.filter((x) => x.fate === fate).map((x) => x.id);
  return p.send("POST", "/me/delete", { password, deletes: of("deleted"), leaves: of("left") });
};
/** Reads what would happen and agrees to it, as the page does. */
const remove = async (p, password) => removeAs(p, (await p.ok("GET", "/me/account")).ifDeleted, password);
const signIn = async (p, agent) => {
  const c = new Client(server);
  await c.ok("POST", "/auth/login", { email: p.user.email, password: PASSWORD }, agent && { "User-Agent": agent });
  return c;
};
/** Every row of every table as text. */
async function rowsWith(s, word) {
  const found = [];
  for (const { name } of await s.sql("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'tickln' AND table_type = 'BASE TABLE'")) {
    found.push(...(await s.sql(`SELECT row_to_json(x)::text AS row FROM tickln."${name}" x`)).filter((r) => r.row.includes(word)).map((r) => `${name}: ${r.row}`));
  }
  return found;
}

test("devices are recognised by a few names", () => {
  const at = (ua) => Object.values(deviceOf(ua)).join(" ");
  assert.equal(at("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"), "Chrome Windows");
  assert.equal(at("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0"), "Edge Windows");
  assert.equal(at("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"), "Safari iPhone");
  assert.equal(at("Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36"), "Samsung Internet Android");
  assert.equal(at("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0"), "Firefox macOS");
  assert.deepEqual([deviceOf("curl/8"), deviceOf(undefined)], [{ browser: null, system: null }, { browser: null, system: null }]);
});

test("sessions: listed, ended one by one or all but this one, and never somebody else's", async () => {
  const p = await person(server);
  const [phone, tablet, stranger] = [await signIn(p, "Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile"), await signIn(p), await person(server)];
  const { sessions } = await p.ok("GET", "/me/account");
  assert.deepEqual(sessions.map((s) => s.current).sort(), [false, false, true]);
  const theirs = sessions.find((s) => s.system === "Android");
  assert.deepEqual([theirs.browser, theirs.current, Object.keys(theirs).sort().join()], ["Chrome", false, "browser,createdAt,current,id,seenAt,system"]);

  assert.equal((await stranger.send("DELETE", `/me/sessions/${theirs.id}`)).body.error.reason, "SESSION_NOT_FOUND");
  const socket = await phone.socket();
  await p.ok("DELETE", `/me/sessions/${theirs.id}`);
  await until(() => socket.disconnected, "the socket on the phone to end");
  socket.close();
  assert.deepEqual([(await phone.send("GET", "/me")).status, (await tablet.send("GET", "/me")).status], [401, 200]);
  for (const id of [theirs.id, "x"]) assert.equal((await p.send("DELETE", `/me/sessions/${id}`)).status, 404);

  await p.ok("POST", "/me/sessions/end-others");
  assert.deepEqual([(await tablet.send("GET", "/me")).status, (await p.send("GET", "/me")).status, (await stranger.send("GET", "/me")).status], [401, 200, 200]);

  await server.sql("UPDATE tickln.sessions SET seen_at = now() - interval '3 days' WHERE user_id = $1", [p.user.id]);
  await p.ok("GET", "/me");
  assert.ok(Date.now() - new Date((await p.ok("GET", "/me/account")).sessions[0].seenAt) < 60_000, "last seen moves along");
});

test("my data: what I wrote or have to do, with names for mentions, and nothing of others", async () => {
  const t = await team(server);
  const mine = await addTask(t.member, t.list.id, "Mine");
  const given = await addTask(t.owner, t.list.id, "Given to me");
  await addTask(t.owner, t.list.id, "Not my business");
  await t.owner.ok("PATCH", `/tasks/${given.id}`, { version: 1, assigneeIds: [t.member.user.id] });
  await t.member.ok("PATCH", `/tasks/${mine.id}`, { version: 1, checklist: [{ id: "a", text: "Step", done: true }] });
  await t.member.ok("POST", `/tasks/${mine.id}/comments`, { body: `Ask @[${t.owner.user.id}]` });
  await t.owner.ok("POST", `/tasks/${mine.id}/comments`, { body: "A private thought of the owner" });
  const res = await t.member.send("GET", "/me/export");
  assert.match(res.headers.get("content-disposition"), /attachment; filename="tickln-data.json"/);
  const { account, workspaces, tasks, comments, sessions } = res.body;
  assert.deepEqual([account.name, account.email, sessions.length], ["member", t.member.user.email, 1]);
  assert.deepEqual(workspaces.map((w) => [w.name, w.role]), [["Team", "member"]]);
  assert.deepEqual(tasks.map((x) => [x.title, x.board, x.list, x.createdByMe, x.assignedToMe]), [["Mine", "Board", "To do", true, false], ["Given to me", "Board", "To do", false, true]]);
  assert.deepEqual(tasks[0].checklist, [{ text: "Step", done: true }]);
  assert.deepEqual(comments.map((c) => [c.body, c.taskTitle]), [["Ask @Owner", "Mine"]]);
  assert.ok(!/private thought|Not my business|hash|token/i.test(JSON.stringify(res.body)));
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  const later = await t.member.ok("GET", "/me/export");
  assert.deepEqual([later.workspaces, later.tasks, later.comments], [[], [], []], "a team somebody was removed from stays closed");
});

test("my data: a due date is the day that was chosen", async () => {
  const t = await team(server);
  const task = await addTask(t.owner, t.list.id, "Due");
  await t.owner.ok("PATCH", `/tasks/${task.id}`, { version: 1, dueOn: "2027-03-31" });
  await addTask(t.owner, t.list.id, "Some day");
  assert.deepEqual((await t.owner.ok("GET", "/me/export")).tasks.map((x) => x.dueOn), ["2027-03-31", null]);
  // The same wherever a date is read as it is.
  assert.deepEqual(await server.sql("SELECT due_on FROM tickln.tasks WHERE id = $1", [task.id]), [{ due_on: "2027-03-31" }]);
});

test("deleting an account deletes only what the person was shown", async () => {
  const t = await team(server, ["member"]);
  await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`, { role: "owner" });
  const read = async () => (await t.owner.ok("GET", "/me/account")).ifDeleted;
  const shown = await read();
  assert.deepEqual(shown.map((x) => x.fate), ["left"]);

  // The other one leaves after the dialog was opened, so the workspace would now be deleted.
  await t.member.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  const refused = await removeAs(t.owner, shown);
  assert.equal(refused.status, 409);
  assert.deepEqual([refused.body.error.code, refused.body.error.reason], ["ACCOUNT_STALE", "ACCOUNT_STALE"]);
  assert.deepEqual(refused.body.error.current, [{ id: t.workspace.id, name: "Team", fate: "deleted" }]);
  assert.equal((await t.owner.ok("GET", `/workspaces/${t.workspace.id}`)).boards.length, 1, "it is all still there");

  // The other way round: shown as deleted, but somebody has joined.
  const alone = await read();
  await join(server, t.owner, t.workspace.id, "member").then((p) => t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${p.user.id}`, { role: "owner" }));
  const joined = await removeAs(t.owner, alone);
  assert.deepEqual([joined.status, joined.body.error.current.map((x) => x.fate)], [409, ["left"]]);

  // A workspace that wasn't on the list at all.
  const before = await read();
  await t.owner.ok("POST", "/workspaces", { name: "New" });
  assert.equal((await removeAs(t.owner, before)).body.error.reason, "ACCOUNT_STALE");

  // Without saying what was shown, nothing happens.
  const silent = await t.owner.send("POST", "/me/delete", { password: PASSWORD });
  assert.deepEqual([silent.status, Object.keys(silent.body.error.problems)], [422, ["deletes", "leaves"]]);
  assert.equal((await removeAs(t.owner, await read())).status, 204);
});

test("deleting an account: the own workspace goes, the team goes on, and no trace of the person is left", async () => {
  const t = await team(server);
  const email = `zenobia.quill@test.example`;
  const p = new Client(server);
  p.user = (await p.ok("POST", "/auth/register", { name: "Zenobia Quill", email, password: PASSWORD })).user;
  const alone = (await p.ok("POST", "/workspaces", { name: "Only mine", boardName: "Diary" })).workspace;
  const link = (await t.owner.ok("POST", `/workspaces/${t.workspace.id}/invites`, { role: "admin" })).invite;
  await p.ok("POST", "/invites/join", { token: link.token });
  const wrote = await addTask(p, t.list.id, "Written by somebody who goes");
  await p.ok("POST", `/tasks/${wrote.id}/comments`, { body: "My words" });
  const theirs = await addTask(t.owner, t.list.id, "Assigned");
  await t.owner.ok("PATCH", `/tasks/${theirs.id}`, { version: 1, assigneeIds: [p.user.id, t.member.user.id], description: `for @[${p.user.id}]` });
  const made = (await p.ok("POST", `/workspaces/${t.workspace.id}/invites`, { role: "viewer" })).invite;
  const other = await signIn(p);
  const socket = await other.socket();

  const { ifDeleted } = await p.ok("GET", "/me/account");
  assert.deepEqual(Object.fromEntries(ifDeleted.map((x) => [x.name, x.fate])), { "Only mine": "deleted", Team: "left" });
  assert.deepEqual((await remove(p, "wrong")).body.error.problems, { password: { code: "PASSWORD_WRONG", values: {} } });
  assert.equal((await p.send("GET", "/me")).status, 200);

  const gone = await remove(p);
  assert.equal(gone.status, 204);
  assert.match(gone.headers.getSetCookie()[0], /tickln_session=;/);
  await until(() => socket.disconnected, "the open page elsewhere to end");
  socket.close();
  assert.deepEqual([(await other.send("GET", "/me")).status, (await new Client(server).send("POST", "/auth/login", { email, password: PASSWORD })).status], [401, 401]);
  assert.equal((await new Client(server).send("POST", "/invites/preview", { token: made.token })).status, 404);
  assert.deepEqual(await server.sql("SELECT 1 FROM tickln.workspaces WHERE id = $1", [alone.id]), []);

  const space = await t.owner.ok("GET", `/workspaces/${t.workspace.id}`);
  assert.ok(!space.members.some((m) => m.userId === p.user.id));
  assert.equal(space.formerMembers.find((m) => m.userId === p.user.id).name, "");
  const { task, comments } = await t.owner.ok("GET", `/tasks/${wrote.id}`);
  assert.deepEqual([task.title, comments.map((c) => [c.body, c.userId])], ["Written by somebody who goes", [["My words", p.user.id]]]);
  assert.deepEqual((await t.owner.ok("GET", `/tasks/${theirs.id}`)).task.assigneeIds, [t.member.user.id]);
  for (const word of ["Zenobia", "zenobia"]) assert.deepEqual(await rowsWith(server, word), [], word);
  await until(async () => (await server.mailsTo(email)).some((m) => /was deleted/.test(m.subject)), "the last message");

  // The address is free again, and the new account has nothing to do with the old one.
  const again = new Client(server);
  const { user } = await again.ok("POST", "/auth/register", { name: "Zenobia again", email, password: PASSWORD });
  assert.notEqual(user.id, p.user.id);
  assert.deepEqual((await again.ok("GET", "/me")).workspaces, []);
});

test("the only owner of a team can't go before somebody else owns it", async () => {
  const t = await team(server);
  await t.owner.ok("POST", "/workspaces", { name: "Second" });
  const refused = await remove(t.owner);
  assert.deepEqual([refused.status, refused.body.error.code, refused.body.error.reason, refused.body.error.values], [409, "LAST_OWNER", "OWNS_TEAMS", { teams: "Team" }]);
  assert.equal((await t.owner.ok("GET", "/me")).workspaces.length, 2, "nothing was deleted, also not the other one");
  await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`, { role: "owner" });
  assert.equal((await remove(t.owner)).status, 204);
  assert.deepEqual((await t.member.ok("GET", "/me")).workspaces.map((w) => w.role), ["owner"]);

  // Somebody who wrote nothing anywhere leaves no row at all.
  const p = await person(server);
  assert.equal((await remove(p)).status, 204);
  assert.deepEqual(await server.sql("SELECT 1 FROM tickln.users WHERE id = $1", [p.user.id]), []);
  const demo = new Client(server);
  await demo.ok("POST", "/demo");
  assert.equal((await remove(demo)).body.error.reason, "DEMO_NO_PASSWORD");
});

test("two owners who go at the same moment don't leave a team without one", async () => {
  for (let i = 0; i < 4; i++) {
    const t = await team(server, ["member"]);
    const second = await join(server, t.owner, t.workspace.id, "member");
    await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${second.user.id}`, { role: "owner" });
    const answers = await overlap(server, "workspaces", t.workspace.id, [() => remove(t.owner), () => remove(second)]);
    assert.deepEqual(answers.map((r) => r.status).sort(), [204, 409]);
    assert.equal((await t.member.ok("GET", `/workspaces/${t.workspace.id}`)).members.filter((m) => m.role === "owner").length, 1);
  }
});

test("assigning somebody while they delete their account neither hangs nor assigns nobody", async () => {
  const t = await team(server);
  const task = await addTask(t.owner, t.list.id, "Contested");
  const assign = () => t.owner.send("PATCH", `/tasks/${task.id}`, { version: 1, assigneeIds: [t.member.user.id] });
  const [gone, given] = await overlap(server, "boards", t.board.id, [() => remove(t.member), assign], 40);
  assert.equal(gone.status, 204);
  assert.ok([200, 422].includes(given.status), String(given.status));
  assert.deepEqual((await t.owner.ok("GET", `/tasks/${task.id}`)).task.assigneeIds, []);
});

test("old tickets that turn up later don't bring a deleted person back", async (ctx) => {
  const old = await testServer({
    prepare: async (db) => {
      const schema = await readFile(new URL("fixtures/old-schema.sql", import.meta.url), "utf8");
      await db.tx((q) => q.exec(schema));
      await db.query("INSERT INTO public.users (username, email, password, is_deleted) VALUES ('rosa', 'rosa@old.example', 'x', 0)");
    },
  });
  ctx.after(() => old.close());
  const c = new Client(old);
  await c.ok("POST", "/auth/forgot", { email: "rosa@old.example" });
  const mail = await until(async () => (await old.mailsTo("rosa@old.example"))[0]);
  await c.ok("POST", "/auth/reset", { token: mail.link.split("#")[1], password: "a brand new horse" });
  await c.ok("POST", "/auth/login", { email: "rosa@old.example", password: "a brand new horse" });
  assert.equal((await remove(c, "a brand new horse")).status, 204);
  await old.sql("INSERT INTO public.tickets (title, user_id, is_deleted) VALUES ('Late', 1, 0)");
  await copyOldData(old.db);
  assert.deepEqual([await old.sql("SELECT 1 FROM tickln.workspaces"), await old.sql("SELECT 1 FROM tickln.users")], [[], []]);
});
