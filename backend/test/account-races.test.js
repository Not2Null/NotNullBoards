// What happens to an account when two things overlap: signing in while the password changes, and anything while the account is deleted.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";
import { addTask, Client, interfere, person, team, testServer, until } from "./helpers.js";

const postgres = Boolean(process.env.DATABASE_URL_TEST);
const OLD = "correct horse", NEW = "a brand new horse";
let server, disturb;
before(async () => (server = await testServer({ prepare: async (db) => void (disturb = interfere(db)) })));
after(() => (disturb?.stop(), server?.close()));

const signIn = (email, password) => new Client(server).send("POST", "/auth/login", { email, password });
const sessions = async (id) => (await server.sql("SELECT count(*)::int AS n FROM tickln.sessions WHERE user_id = $1", [id]))[0].n;

test("a sign-in that began with the old password gives no session once the password is another", async () => {
  const ways = {
    change: (p) => p.ok("POST", "/me/password", { current: OLD, next: NEW }),
    async reset(p) {
      await new Client(server).ok("POST", "/auth/forgot", { email: p.user.email });
      const link = await until(async () => (await server.mailsTo(p.user.email)).find((m) => m.link.includes("reset-password"))?.link, "the link");
      await new Client(server).ok("POST", "/auth/reset", { token: link.split("#")[1], password: NEW });
    },
  };
  for (const [name, way] of Object.entries(ways)) {
    const p = await person(server);
    // The sign-in has read the old hash, and before it goes on the password is changed.
    const held = disturb.hold("SELECT * FROM tickln.users WHERE email", { late: true });
    const late = signIn(p.user.email, OLD);
    await held.reached;
    await way(p);
    const before = await sessions(p.user.id);
    held.release();
    const answer = await late;
    assert.deepEqual([answer.status, answer.body.error?.code], [401, "BAD_CREDENTIALS"], name);
    assert.equal(answer.headers.getSetCookie().length, 0, name);
    assert.equal(await sessions(p.user.id), before, name);
    assert.equal((await signIn(p.user.email, NEW)).status, 200, name);
  }
});

test("two first sign-ins at once on an account from before both work", async () => {
  const p = await person(server);
  await server.sql("UPDATE tickln.users SET password_hash = $2 WHERE id = $1", [p.user.id, await bcrypt.hash(OLD, 4)]);
  const held = disturb.hold("SELECT * FROM tickln.users WHERE email", { late: true });
  const late = signIn(p.user.email, OLD);
  await held.reached;
  held.release();
  const second = await signIn(p.user.email, OLD);
  assert.deepEqual([(await late).status, second.status], [200, 200]);
  // And with the new hash certainly there before the other one goes on.
  await server.sql("UPDATE tickln.users SET password_hash = $2 WHERE id = $1", [p.user.id, await bcrypt.hash(OLD, 4)]);
  const again = disturb.hold("SELECT * FROM tickln.users WHERE email", { late: true });
  const slow = signIn(p.user.email, OLD);
  await again.reached;
  await server.sql("UPDATE tickln.users SET password_hash = (SELECT password_hash FROM tickln.users WHERE id = $2) WHERE id = $1", [p.user.id, (await person(server)).user.id]);
  again.release();
  assert.equal((await slow).status, 200, "the hash is another, but the typed password still fits");
});

test("while an account is deleted, nothing new begins with it", { skip: !postgres && "PGlite does one thing after the other" }, async () => {
  const host = await team(server, []);
  const attempts = {
    "making a workspace": (p) => p.send("POST", "/workspaces", { name: "Too late" }),
    "joining a workspace": async (p) => p.accept(),
    "changing the name": (p) => p.send("PATCH", "/me", { name: "Back again" }),
    "changing the password": (p) => p.send("POST", "/me/password", { current: OLD, next: NEW }),
  };
  for (const [what, attempt] of Object.entries(attempts)) for (const wrote of [true, false]) {
    const t = await team(server, ["member"]);
    const p = t.member;
    if (wrote) await addTask(p, t.list.id, "Stays"); // then the row of the person stays too, without a name
    const { invite } = await host.owner.ok("POST", `/workspaces/${host.workspace.id}/invites`, { role: "viewer" });
    p.accept = () => p.join(invite.token);
    const { ifDeleted } = await p.ok("GET", "/me/account");
    const held = disturb.hold("DELETE FROM tickln.sessions WHERE user_id = $1 RETURNING");
    const leaves = ifDeleted.map((x) => x.id);
    const gone = p.send("POST", "/me/delete", { password: OLD, deletes: [], leaves });
    await held.reached;
    const late = attempt(p);
    await until(async () => (await server.sql("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).length, "the other request to wait");
    held.release();
    const name = `${what}, ${wrote ? "with" : "without"} something written`;
    assert.equal((await gone).status, 204, name);
    assert.equal((await late).status, 401, name);
    assert.deepEqual(await server.sql("SELECT workspace_id FROM tickln.members WHERE user_id = $1", [p.user.id]), [], name);
    assert.deepEqual(await server.sql("SELECT name, password_hash FROM tickln.users WHERE id = $1", [p.user.id]), wrote ? [{ name: "", password_hash: null }] : [], name);
    assert.deepEqual(await server.sql("SELECT w.name FROM tickln.workspaces w WHERE NOT EXISTS (SELECT 1 FROM tickln.members m WHERE m.workspace_id = w.id AND m.role = 'owner')"), [], name);
  }
});

test("a workspace made or joined while the account is being deleted stops the deletion", { skip: !postgres && "PGlite does one thing after the other" }, async () => {
  const host = await team(server, []);
  const attempts = {
    "making a workspace": (p) => p.send("POST", "/workspaces", { name: "Just in time" }),
    "joining a workspace": (p, token) => p.send("POST", "/invites/join", { token }),
  };
  for (const [what, attempt] of Object.entries(attempts)) {
    const p = (await team(server, ["member"])).member;
    const { invite } = await host.owner.ok("POST", `/workspaces/${host.workspace.id}/invites`, { role: "viewer" });
    const { ifDeleted } = await p.ok("GET", "/me/account");
    // The deletion has dealt with every workspace it knows, and doesn't hold the row of the person yet.
    const held = disturb.hold("SELECT password_hash FROM tickln.users WHERE id = $1 FOR UPDATE");
    const going = p.send("POST", "/me/delete", { password: OLD, deletes: [], leaves: ifDeleted.map((x) => x.id) });
    await held.reached;
    const made = await attempt(p, invite.token);
    assert.ok(made.status < 300, `${what}: ${made.status}`);
    held.release();
    const answer = await going;
    assert.deepEqual([answer.status, answer.body?.error?.reason, answer.body?.error?.current.length], [409, "ACCOUNT_STALE", ifDeleted.length + 1], what);
    // Nothing of the deletion happened, and the new facts are the ones in the answer.
    const now = (await p.ok("GET", "/me/account")).ifDeleted;
    const byId = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));
    assert.deepEqual(byId(answer.body.error.current), byId(now), what);
  }
});

test("a remembered answer to a new role holds no name, and repeating the request still gets one", async () => {
  const t = await team(server, ["member"]);
  await t.member.ok("PATCH", "/me", { name: "Zenobia Quill" });
  const change = () => t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`, { role: "admin" }, { "X-Mutation-Id": "7d0e0b52-6a0f-4a51-9f0b-0d2a3f0c1b11" });
  const first = await change();
  assert.deepEqual([first.member.name, first.member.role], ["Zenobia Quill", "admin"]);
  assert.deepEqual(await change(), first);
  assert.deepEqual((await server.sql("SELECT body FROM tickln.mutations WHERE body::text LIKE '%Zenobia%'")), []);
  const { ifDeleted } = await t.member.ok("GET", "/me/account");
  await t.member.ok("POST", "/me/delete", { password: OLD, deletes: [], leaves: ifDeleted.map((x) => x.id) });
  assert.deepEqual((await change()).member.name, "");
});
