// What whoever runs it relies on: log lines, the id of a request, the two checks and an orderly stop.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client, freshDatabase, person, team, testServer, until } from "./helpers.js";

/** Collects what is logged while a test runs. */
function listen(ctx) {
  const lines = [];
  for (const method of ["log", "warn", "error"]) ctx.mock.method(console, method, (text) => lines.push(text));
  return { lines, requests: () => lines.map((l) => JSON.parse(l)).filter((l) => l.message === "request") };
}

test("one line for each request: route, status, time and id, and nothing private", async (ctx) => {
  const { lines, requests } = listen(ctx);
  const server = await testServer({ logRequests: true });
  ctx.after(() => server.close());
  const t = await team(server);
  const { invite } = await t.owner.ok("POST", `/workspaces/${t.workspace.id}/invites`, { role: "viewer" });
  await new Client(server).ok("POST", "/invites/preview", { token: invite.token });
  await new Client(server).send("POST", "/auth/login", { email: t.owner.user.email, password: "a wrong secret" });
  await new Client(server).send("GET", "/nothing/here?secret=in-the-address");
  await new Client(server).send("POST", "/auth/login", { email: "x" }, { Origin: "https://evil.example" });
  await t.owner.ok("GET", "/health");
  const seen = await t.owner.send("GET", "/me");
  await until(() => requests().some((r) => r.id === seen.headers.get("x-request-id")));

  const mine = requests().find((r) => r.id === seen.headers.get("x-request-id"));
  assert.deepEqual({ ...mine, time: null, ms: null }, { time: null, level: "info", message: "request", id: mine.id, method: "GET", route: "/api/me", status: 200, ms: null, user: t.owner.user.id });
  assert.ok(mine.ms >= 0 && Date.now() - new Date(mine.time) < 10_000);
  const has = (route, status) => requests().some((r) => r.route === route && r.status === status);
  assert.ok(has("/api/invites/preview", 200) && has("/api/auth/login", 401) && has(null, 404) && has(null, 403));
  assert.ok(!requests().some((r) => r.route?.includes("health")), "a check that is well isn't logged");
  assert.equal(new Set(requests().map((r) => r.id)).size, requests().length);
  const all = lines.join("\n");
  for (const secret of [invite.token, t.owner.user.email, "@test.example", "correct horse", "a wrong secret", "in-the-address", "127.0.0.1", t.owner.cookie.split("=")[1], '"Owner"']) {
    assert.ok(!all.includes(secret), secret);
  }
});

test("an error can be found by the id of its answer, without what the database says about the row", async (ctx) => {
  const { lines } = listen(ctx);
  const server = await testServer();
  ctx.after(() => server.close());
  const p = await person(server);
  const real = server.db.query;
  server.db.query = async () => {
    throw Object.assign(new Error("duplicate key value"), { code: "23505", constraint: "users_email_key", detail: "Key (email)=(ana@private.example) already exists." });
  };
  const res = await p.send("GET", "/me");
  server.db.query = real;
  assert.deepEqual([res.status, res.body.error.code], [500, "INTERNAL"]);
  const found = lines.map((l) => JSON.parse(l)).find((l) => l.id === res.headers.get("x-request-id"));
  assert.deepEqual([found.level, found.message, found.error.code, found.error.constraint], ["error", "Request failed", "23505", "users_email_key"]);
  assert.ok(found.error.at.length > 0);
  assert.ok(!lines.join().includes("private.example"));
});

test("live says that the process answers, ready says that it can work", async (ctx) => {
  listen(ctx);
  const server = await testServer();
  ctx.after(() => server.close());
  const c = new Client(server);
  const both = async () => [await c.send("GET", "/health/live"), await c.send("GET", "/health/ready")];
  assert.deepEqual((await both()).map((r) => [r.status, r.body]), [[200, { ok: true }], [200, { ok: true, database: true, live: true }]]);

  const real = server.db.query;
  server.db.query = async () => { throw Object.assign(new Error("connect"), { code: "ECONNREFUSED" }); };
  const [live, ready] = await both();
  assert.deepEqual([live.status, ready.status, ready.body], [200, 503, { ok: false, database: false, live: true }]);
  // A database that doesn't answer at all counts as gone after two seconds.
  server.db.query = () => new Promise(() => {});
  const start = Date.now();
  assert.equal((await c.send("GET", "/health/ready")).status, 503);
  assert.ok(Date.now() - start < 4000);
  server.db.query = real;
  assert.equal((await c.send("GET", "/health/ready")).status, 200);
});

test("told to stop, a process isn't ready any more, finishes what runs, and ends with 0", async (ctx) => {
  const dir = await mkdtemp(path.join(tmpdir(), "tickln-stop-"));
  const database = await freshDatabase();
  const port = await new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
  const child = fork("index.js", {
    cwd: fileURLToPath(new URL("..", import.meta.url)), silent: true,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: String(port), DATABASE_URL: database.config.databaseUrl ?? "", PGLITE_DIR: path.join(dir, "db"), MAIL_DIR: path.join(dir, "mail"), DRAIN_MS: "700" },
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (output += d));
  const ended = once(child, "exit");
  ctx.after(async () => {
    child.kill();
    await ended;
    await database.drop();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  });
  const c = new Client({ url: `http://127.0.0.1:${port}` });
  const ready = () => c.send("GET", "/health/ready").then((r) => r.status, () => 0);
  await until(async () => (await ready()) === 200, "the process to start", 30_000);
  const { user } = await c.ok("POST", "/auth/register", { name: "Last", email: "last@test.example", password: "correct horse" });

  if (process.platform === "win32") child.send("shutdown"); // a signal ends a process there without asking
  else child.kill("SIGTERM");
  await until(async () => (await ready()) === 503, "the process to say that it goes");
  assert.equal((await c.ok("PATCH", "/me", { name: "Still served" })).user.id, user.id, "until the proxies have noticed");
  assert.deepEqual(await ended, [0, null], output);
  assert.equal(await ready(), 0);
  const said = output.trim().split("\n").map((l) => JSON.parse(l).message);
  assert.deepEqual([said.includes("Stopping"), said.at(-1)], [true, "Stopped"]);
  assert.ok(!output.includes("last@test.example"));
});
