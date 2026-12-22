import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { addTask, Client, person, team, testServer } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

/** Every route of the running server, as "METHOD /path". */
function registeredRoutes(router, found = []) {
  for (const layer of router.stack) {
    if (layer.route) for (const method of Object.keys(layer.route.methods)) found.push(`${method.toUpperCase()} ${layer.route.path}`);
    else if (layer.handle.stack) registeredRoutes(layer.handle, found);
  }
  return found;
}

const PUBLIC = ["GET /api/health", "GET /api/health/live", "GET /api/health/ready", "POST /auth/register", "POST /auth/login", "POST /auth/logout", "POST /demo", "POST /invites/preview",
  "POST /auth/forgot", "POST /auth/reset/check", "POST /auth/reset", "POST /auth/confirm"]; // the last three need the secret from a message
const OWN = ["GET /me", "GET /me/account", "POST /me/confirm", "GET /me/export", "POST /me/delete", "DELETE /me/sessions/:id", "POST /me/sessions/end-others", "PATCH /me", "POST /me/password", "POST /workspaces", "POST /invites/join", "GET /me/tasks", "GET /updates", "POST /updates/read"];
// Allowed for a viewer: reading, and leaving (checked separately).
const READ = ["GET /workspaces/:id", "GET /boards/:id", "GET /boards/:id/archive", "GET /tasks/:id"];

test("every route refuses strangers, and viewers can't write", async () => {
  const t = await team(server);
  const { label } = await t.owner.ok("POST", `/workspaces/${t.workspace.id}/labels`, { name: "L", color: "red" });
  const task = await addTask(t.owner, t.list.id, "Secret");
  const { comment } = await t.owner.ok("POST", `/tasks/${task.id}/comments`, { body: "Secret" });
  const { invite } = await t.owner.ok("POST", `/workspaces/${t.workspace.id}/invites`, { role: "viewer" });
  const w = `/workspaces/${t.workspace.id}`;
  const calls = {
    "GET /workspaces/:id": [w],
    "PATCH /workspaces/:id": [w, { name: "Mine" }],
    "DELETE /workspaces/:id": [w],
    "PATCH /workspaces/:id/members/:userId": [`${w}/members/${t.member.user.id}`, { role: "viewer" }],
    "DELETE /workspaces/:id/members/:userId": [`${w}/members/${t.member.user.id}`],
    "GET /workspaces/:id/invites": [`${w}/invites`],
    "DELETE /workspaces/:id/invites/:inviteId": [`${w}/invites/${invite.id}`],
    "POST /workspaces/:id/invites": [`${w}/invites`, { role: "viewer" }],
    "POST /workspaces/:id/labels": [`${w}/labels`, { name: "New", color: "red" }],
    "PATCH /workspaces/:id/labels/:labelId": [`${w}/labels/${label.id}`, { name: "New" }],
    "DELETE /workspaces/:id/labels/:labelId": [`${w}/labels/${label.id}`],
    "POST /workspaces/:id/boards": [`${w}/boards`, { name: "New" }],
    "GET /boards/:id": [`/boards/${t.board.id}`],
    "GET /boards/:id/archive": [`/boards/${t.board.id}/archive`],
    "PATCH /boards/:id": [`/boards/${t.board.id}`, { name: "New" }],
    "POST /boards/:id/lists": [`/boards/${t.board.id}/lists`, { name: "New" }],
    "PATCH /lists/:id": [`/lists/${t.list.id}`, { name: "New" }],
    "POST /lists/:id/tasks": [`/lists/${t.list.id}/tasks`, { title: "New" }],
    "GET /tasks/:id": [`/tasks/${task.id}`],
    "PATCH /tasks/:id": [`/tasks/${task.id}`, { version: 1, title: "New" }],
    "POST /tasks/:id/move": [`/tasks/${task.id}/move`, { listId: t.done.id, afterId: null }],
    "POST /tasks/:id/comments": [`/tasks/${task.id}/comments`, { body: "New" }],
    "PATCH /comments/:id": [`/comments/${comment.id}`, { version: 1, body: "New" }],
    "DELETE /comments/:id": [`/comments/${comment.id}`],
  };
  assert.deepEqual(registeredRoutes(server.app.router).sort(), [...PUBLIC, ...OWN, ...Object.keys(calls)].sort(), "a new route needs a line in this test");

  assert.ok(!registeredRoutes(server.app.router).some((route) => route.includes(":token")), "a secret never stands in an address, where every proxy would log it");

  const everything = async () => JSON.stringify([
    await t.owner.ok("GET", w), await t.owner.ok("GET", `/boards/${t.board.id}`), await t.owner.ok("GET", `/tasks/${task.id}`),
    await t.owner.ok("GET", `${w}/invites`)]);
  const before = await everything();
  const stranger = await person(server, "Stranger");
  await stranger.ok("POST", "/workspaces", { name: "Their own" });
  for (const [route, [path, body]] of Object.entries(calls)) {
    const method = route.split(" ")[0];
    assert.equal((await new Client(server).send(method, path, body)).status, 401, `no session: ${route}`);
    const refused = await stranger.send(method, path, body);
    assert.deepEqual([refused.status, refused.body.error.code], [404, "NOT_FOUND"], `stranger: ${route}`);
    assert.equal((await t.viewer.send(method, path, body)).status, READ.includes(route) ? 200 : 403, `viewer: ${route}`);
  }
  for (const route of OWN) {
    const [method, path] = route.split(" ");
    assert.equal((await new Client(server).send(method, path)).status, 401, route);
  }
  assert.equal(await everything(), before, "nothing changed");
  assert.equal((await t.viewer.send("DELETE", `${w}/members/${t.viewer.user.id}`)).status, 204, "a viewer may leave");
});

test("ids from another workspace can't be smuggled in", async () => {
  const [a, b] = [await team(server), await team(server)];
  const mine = await addTask(a.member, a.list.id, "Mine");
  const theirs = await addTask(b.member, b.list.id, "Theirs");
  const { label } = await b.owner.ok("POST", `/workspaces/${b.workspace.id}/labels`, { name: "L", color: "red" });
  const field = async (method, path, body) => Object.keys((await a.owner.send(method, path, body)).body.error.fields ?? {});
  assert.deepEqual(await field("PATCH", `/tasks/${mine.id}`, { version: 1, assigneeIds: [b.owner.user.id] }), ["assigneeIds"]);
  assert.deepEqual(await field("PATCH", `/tasks/${mine.id}`, { version: 1, labelIds: [label.id] }), ["labelIds"]);
  assert.deepEqual(await field("POST", `/tasks/${mine.id}/move`, { listId: b.list.id, afterId: null }), ["listId"]);
  assert.deepEqual(await field("POST", `/tasks/${mine.id}/move`, { listId: a.list.id, afterId: theirs.id }), ["afterId"]);
  assert.deepEqual(await field("PATCH", `/lists/${a.list.id}`, { afterId: b.list.id }), ["afterId"]);
  assert.equal((await a.owner.send("DELETE", `/workspaces/${a.workspace.id}/labels/${label.id}`)).status, 404);
  assert.equal((await a.owner.send("DELETE", `/workspaces/${a.workspace.id}/members/${b.member.user.id}`)).status, 404);
  assert.deepEqual((await a.owner.ok("GET", `/tasks/${mine.id}`)).task, mine);
});

test("admins manage members, only owners manage admins", async () => {
  const t = await team(server, ["admin", "member"]);
  const w = `/workspaces/${t.workspace.id}`;
  const code = async (p, method, path, body) => (await p.send(method, path, body)).body?.error.code;
  assert.equal(await code(t.admin, "PATCH", `${w}/members/${t.owner.user.id}`, { role: "viewer" }), "FORBIDDEN");
  assert.equal(await code(t.admin, "PATCH", `${w}/members/${t.admin.user.id}`, { role: "owner" }), "FORBIDDEN");
  assert.equal(await code(t.admin, "PATCH", `${w}/members/${t.member.user.id}`, { role: "admin" }), "FORBIDDEN");
  assert.equal(await code(t.admin, "DELETE", `${w}/members/${t.owner.user.id}`), "FORBIDDEN");
  assert.equal(await code(t.admin, "POST", `${w}/invites`, { role: "admin" }), "FORBIDDEN");
  assert.equal(await code(t.owner, "POST", `${w}/invites`, { role: "owner" }), "VALIDATION");
  assert.equal(await code(t.owner, "PATCH", `${w}/members/${t.owner.user.id}`, { role: "admin" }), "LAST_OWNER");
  assert.equal(await code(t.owner, "DELETE", `${w}/members/${t.owner.user.id}`), "LAST_OWNER");
  await t.admin.ok("PATCH", `${w}/members/${t.member.user.id}`, { role: "viewer" });
  assert.equal(await code(t.member, "POST", `/lists/${t.list.id}/tasks`, { title: "x" }), "FORBIDDEN", "a new role counts at once");
});

test("invitations: preview, joining twice, withdrawal and expiry", async () => {
  const t = await team(server);
  const w = `/workspaces/${t.workspace.id}`;
  const { invite } = await t.owner.ok("POST", `${w}/invites`, { role: "viewer" });
  assert.deepEqual(await new Client(server).ok("POST", "/invites/preview", { token: invite.token }), {
    inviterName: "Owner", workspaceName: "Team", boardName: null, role: "viewer", expiresAt: invite.expiresAt });
  assert.deepEqual(await t.member.ok("POST", "/invites/join", { token: invite.token }), { workspaceId: t.workspace.id, boardId: null });
  assert.equal((await t.owner.ok("GET", w)).members.find((m) => m.userId === t.member.user.id).role, "member", "a link never lowers a role");

  const task = await addTask(t.member, t.list.id, "Made by somebody who leaves");
  await t.owner.ok("DELETE", `${w}/members/${t.member.user.id}`);
  assert.equal((await t.member.send("POST", "/invites/join", { token: invite.token })).body.error.code, "INVITE_INVALID", "a removed person can't use an old link");
  assert.deepEqual((await t.owner.ok("GET", w)).formerMembers.map((m) => m.userId), [task.createdBy]);

  const second = (await t.owner.ok("POST", `${w}/invites`, { role: "member" })).invite;
  await server.sql("UPDATE tickln.invites SET expires_at = now() WHERE id = $1", [second.id]);
  assert.equal((await t.member.send("POST", "/invites/preview", { token: second.token })).status, 404);
  for (const token of ["\0", "", undefined, 5, { a: 1 }]) assert.equal((await t.member.send("POST", "/invites/preview", { token })).status, 404);

  const demo = new Client(server);
  await demo.ok("POST", "/demo");
  const third = (await t.owner.ok("POST", `${w}/invites`, { role: "member" })).invite;
  assert.equal((await demo.send("POST", "/invites/join", { token: third.token })).body.error.code, "DEMO_ACCOUNT");
});

test("a role that was taken away doesn't come back through an old link", async () => {
  const t = await team(server, ["admin", "member"]);
  const w = `/workspaces/${t.workspace.id}`;
  const link = async (by, role) => (await by.ok("POST", `${w}/invites`, { role })).invite;
  const [admin, member, viewer] = [await link(t.owner, "admin"), await link(t.owner, "member"), await link(t.owner, "viewer")];
  const own = await link(t.admin, "viewer");
  const open = async () => (await t.owner.ok("GET", `${w}/invites`)).invites.map((i) => i.id);
  await t.owner.ok("PATCH", `${w}/members/${t.member.user.id}`, { role: "admin" });
  assert.ok((await open()).includes(admin.id), "more rights withdraw nobody else's link");

  await t.owner.ok("PATCH", `${w}/members/${t.admin.user.id}`, { role: "member" });
  assert.deepEqual((await open()).filter((id) => [admin.id, member.id, viewer.id, own.id].includes(id)).sort(), [member.id, viewer.id].sort());
  await t.owner.ok("PATCH", `${w}/members/${t.admin.user.id}`, { role: "viewer" });
  await t.admin.ok("DELETE", `${w}/members/${t.admin.user.id}`);
  for (const { token } of [admin, member, own]) assert.equal((await t.admin.send("POST", "/invites/join", { token })).body.error.code, "INVITE_INVALID");
  await t.admin.ok("POST", "/invites/join", { token: viewer.token });
  assert.equal((await t.owner.ok("GET", w)).members.find((m) => m.userId === t.admin.user.id).role, "viewer");
});

test("open invitations are listed without their token and can be withdrawn", async () => {
  const t = await team(server, ["admin"]);
  const w = `/workspaces/${t.workspace.id}`;
  await server.sql("DELETE FROM tickln.invites WHERE workspace_id = $1", [t.workspace.id]);
  const { token, ...invite } = (await t.owner.ok("POST", `${w}/invites`, { role: "admin" })).invite;
  const old = (await t.owner.ok("POST", `${w}/invites`, { role: "viewer" })).invite;
  await server.sql("UPDATE tickln.invites SET expires_at = now() WHERE id = $1", [old.id]);
  assert.deepEqual(await t.admin.ok("GET", `${w}/invites`), { invites: [{ id: invite.id, role: "admin", boardId: null, createdBy: t.owner.user.id, expiresAt: invite.expiresAt }] });
  const other = await team(server, []);
  assert.equal((await other.owner.send("DELETE", `/workspaces/${other.workspace.id}/invites/${invite.id}`)).status, 404, "only through its own workspace");
  await t.admin.ok("DELETE", `${w}/invites/${invite.id}`);
  assert.equal((await new Client(server).send("POST", "/invites/preview", { token })).status, 404);
  assert.deepEqual((await t.owner.ok("GET", `${w}/invites`)).invites, []);
  for (const id of [invite.id, "x"]) assert.equal((await t.owner.send("DELETE", `${w}/invites/${id}`)).status, 404);
});

test("a demo ends after 24 hours with everything in it", async () => {
  const demo = new Client(server), guest = new Client(server);
  const { workspaceId, boardId } = await demo.ok("POST", "/demo");
  const kept = await guest.ok("POST", "/demo");
  const { invite } = await demo.ok("POST", `/workspaces/${workspaceId}/invites`, { role: "member" });
  await guest.ok("POST", "/invites/join", { token: invite.token });
  const { lists } = await guest.ok("GET", `/boards/${boardId}`);
  await addTask(guest, lists[0].id, "By a guest");
  const [{ hours }] = await server.sql("SELECT extract(epoch FROM expires_at - now())::float / 3600 AS hours FROM tickln.workspaces WHERE id = $1", [workspaceId]);
  assert.ok(hours > 23.9 && hours <= 24);

  await server.sql("UPDATE tickln.workspaces SET expires_at = now() WHERE id = $1", [workspaceId]);
  await server.sql("UPDATE tickln.users SET expires_at = now() WHERE id IN (SELECT user_id FROM tickln.members WHERE workspace_id = $1) AND id <> $2", [workspaceId, kept.user.id]);
  assert.equal((await demo.send("GET", `/boards/${boardId}`)).status, 404, "closed on time, before the clean-up");
  await server.cleanUp();
  assert.deepEqual(await server.sql("SELECT id FROM tickln.workspaces WHERE id = $1", [workspaceId]), []);
  assert.equal((await demo.send("GET", "/me")).status, 401);
  assert.equal((await guest.ok("GET", `/boards/${kept.boardId}`)).board.id, kept.boardId, "the other sample is untouched");
  const [{ n }] = await server.sql("SELECT count(*)::int AS n FROM tickln.users WHERE demo");
  assert.equal(n, 4 + 4, "only the people of the two open samples are left"); // the invitation test opened one too
});

test("login doesn't work with another session's leftovers", async () => {
  const p = await person(server);
  for (const cookie of ["tickln_session=", `tickln_session=${"a".repeat(43)}`, `tickln_session=${randomUUID()}`, "x"]) {
    p.cookie = cookie;
    assert.equal((await p.send("GET", "/me")).status, 401);
  }
  const rows = await server.sql("SELECT token_hash FROM tickln.sessions LIMIT 50");
  assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.token_hash)), "only hashes are stored");
});
