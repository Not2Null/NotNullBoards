// What must never be readable in the database: links and tokens, wherever they are kept.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { Client, person, team, testServer } from "./helpers.js";

/** Every row of every table as text, to look for something that must not be there. */
async function everythingStored(server) {
  const tables = await server.sql("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'tickln' AND table_type = 'BASE TABLE'");
  assert.ok(tables.length > 15);
  const all = [];
  for (const { name } of tables) all.push(...(await server.sql(`SELECT row_to_json(x)::text AS row FROM tickln."${name}" x`)).map((r) => `${name}: ${r.row}`));
  return all;
}

test("no table holds an invitation link or a session readable, and a repeated request still gets a link that works", async (ctx) => {
  const server = await testServer();
  ctx.after(() => server.close());
  const t = await team(server, ["admin"]);
  const at = `/workspaces/${t.workspace.id}/invites`;
  const once = { "X-Mutation-Id": randomUUID() };
  const { invite: first } = await t.admin.ok("POST", at, { role: "member" }, once);
  const { invite: second } = await t.admin.ok("POST", at, { role: "member" }, once);
  const { token, ...rest } = second;
  assert.deepEqual({ ...rest, token: first.token }, first, "the same invitation");
  assert.notEqual(token, first.token);
  assert.equal((await t.owner.ok("GET", at)).invites.filter((i) => i.id === first.id).length, 1);

  const rows = await everythingStored(server);
  const session = t.admin.cookie.split("=")[1];
  for (const secret of [first.token, token, session]) assert.deepEqual(rows.filter((row) => row.includes(secret)), []);
  assert.ok(rows.some((row) => row.startsWith("mutations: ") && row.includes(first.id)), "the answer itself is remembered");

  assert.equal((await new Client(server).send("POST", "/invites/preview", { token: first.token })).status, 404, "nobody got the link of the lost answer");
  assert.equal((await (await person(server)).send("POST", "/invites/join", { token })).status, 200);

  // Repeating the request brings back neither a withdrawn link nor rights that are gone.
  await t.owner.ok("DELETE", `${at}/${first.id}`);
  assert.equal((await t.admin.send("POST", at, { role: "member" }, once)).body.error.reason, "INVITE_NOT_FOUND");
  await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}/members/${t.admin.user.id}`, { role: "viewer" });
  assert.equal((await t.admin.send("POST", at, { role: "member" }, once)).status, 403);
});

test("links from before they were hashed keep working, and remembered answers lose them", async (ctx) => {
  const dir = new URL("../migrations/", import.meta.url);
  const [token, space, user] = ["A_readable-link-from-before".padEnd(43, "x"), randomUUID(), randomUUID()];
  const server = await testServer({
    prepare: (db) => db.tx(async (q) => {
      await q.exec("CREATE SCHEMA tickln; CREATE TABLE tickln.migrations (name text PRIMARY KEY, ran_at timestamptz NOT NULL DEFAULT now())");
      for (const file of (await readdir(dir)).filter((f) => f < "008").sort()) {
        await q.exec(await readFile(new URL(file, dir), "utf8"));
        await q("INSERT INTO tickln.migrations (name) VALUES ($1)", [file]);
      }
      await q("INSERT INTO tickln.users (id, name, email, color) VALUES ($1, 'Owner', 'o@test.example', '#2563eb')", [user]);
      await q("INSERT INTO tickln.workspaces (id, name) VALUES ($1, 'Before')", [space]);
      await q("INSERT INTO tickln.members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [space, user]);
      await q("INSERT INTO tickln.invites (token, workspace_id, role, created_by, expires_at) VALUES ($1, $2, 'member', $3, now() + interval '1 day')", [token, space, user]);
      for (const body of [{ invite: { id: "kept", token } }, { task: { id: "other" } }, null]) {
        await q("INSERT INTO tickln.mutations (user_id, id, fingerprint, status, body) VALUES ($1, $2, 'x', 200, $3)", [user, randomUUID(), body && JSON.stringify(body)]);
      }
    }),
  });
  ctx.after(() => server.close());
  assert.deepEqual((await everythingStored(server)).filter((row) => row.includes(token)), []);
  const bodies = (await server.sql("SELECT body FROM tickln.mutations")).map((r) => JSON.stringify(r.body)).sort();
  assert.deepEqual(bodies, ['{"invite":{"id":"kept"}}', '{"task":{"id":"other"}}', "null"].sort());
  assert.deepEqual(await (await person(server)).ok("POST", "/invites/join", { token }), { workspaceId: space, boardId: null });
});
