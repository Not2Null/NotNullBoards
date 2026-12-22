import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { copyOldData, migrate } from "../src/migrate.js";
import { addTask, Client, person, team, testServer } from "./helpers.js";

test("input: every problem is named, nothing breaks the server", async (ctx) => {
  const server = await testServer();
  ctx.after(() => server.close());
  const fresh = new Client(server);
  const fields = async (client, method, path, body) => {
    const res = await client.send(method, path, body);
    assert.equal(res.status, 422, `${path} ${JSON.stringify(body)?.slice(0, 80)} -> ${JSON.stringify(res.body)?.slice(0, 200)}`);
    return Object.keys(res.body.error.fields).sort();
  };
  assert.deepEqual(await fields(fresh, "POST", "/auth/register", {}), ["email", "name", "password"]);
  assert.deepEqual(await fields(fresh, "POST", "/auth/register", { name: "A", email: "nope", password: "short" }), ["email", "password"]);
  assert.deepEqual(await fields(fresh, "POST", "/auth/register", { name: "A", email: "a@b.example", password: "correct horse ".repeat(10) }), ["password"]);

  const t = await team(server);
  const again = await fresh.send("POST", "/auth/register", { name: "A", email: t.owner.user.email, password: "surely long enough" });
  assert.deepEqual([again.status, again.body.error.code, Object.keys(again.body.error.fields)], [409, "EMAIL_TAKEN", ["email"]]);

  const task = await addTask(t.member, t.list.id, "T");
  const bad = { title: ["", " ", 5, "x".repeat(256), "\0", "\ud800"], description: [null, "x".repeat(10_001)], priority: ["huge", null, {}],
    dueOn: ["2027-02-30", "tomorrow", "1999-01-01", 5], assigneeIds: ["x", ["x"], [null]], labelIds: [{}], archived: ["yes", null],
    checklist: [{}, [{}], [null], [{ id: "a", text: "x", done: 1 }], [{ id: "a", text: "x", done: true }, { id: "a", text: "y", done: true }]] };
  for (const [key, values] of Object.entries(bad)) for (const value of values) {
    assert.deepEqual(await fields(t.member, "PATCH", `/tasks/${task.id}`, { version: 1, [key]: value }), [key]);
  }
  for (const version of [undefined, 0, "1", 1.5]) assert.deepEqual(await fields(t.member, "PATCH", `/tasks/${task.id}`, { version, title: "x" }), ["version"]);
  for (const body of [{ version: 1 }, { version: 1, number: 9 }]) assert.deepEqual(await fields(t.member, "PATCH", `/tasks/${task.id}`, body), ["body"]);
  assert.deepEqual(await fields(t.member, "PATCH", "/me", []), ["body"]);
  for (const id of ["1", "%27", "x".repeat(300), "%00"]) assert.equal((await t.member.send("GET", `/tasks/${id}`)).status, 404, id);
  assert.equal((await t.member.send("GET", "/tasks/%E0%A4%A")).status, 400);
  assert.equal((await t.member.send("GET", `/boards/${t.board.id}?since=-1&since=2`)).status, 200);

  const code = async (...args) => { const r = await t.member.send(...args); return [r.status, r.body.error.code]; };
  const at = `/lists/${t.list.id}/tasks`;
  assert.deepEqual(await code("POST", at, "{oops"), [400, "BAD_JSON"]);
  assert.deepEqual(await code("POST", at, { title: "x".repeat(600_000) }), [413, "TOO_LARGE"]);
  assert.deepEqual(await code("POST", at, "title=x", { "Content-Type": "application/x-www-form-urlencoded" }), [415, "JSON_ONLY"]);
  assert.deepEqual(await code("POST", at, { title: "x" }, { Origin: "https://evil.example" }), [403, "BAD_ORIGIN"]);
  assert.deepEqual(await code("GET", "/nothing"), [404, "NOT_FOUND"]);
  const emoji = "Ünïcode 🚀 'quotes'; DROP TABLE";
  assert.equal((await addTask(t.member, t.list.id, emoji)).title, emoji);

  const { headers } = await t.member.send("GET", "/me");
  assert.equal(headers.get("x-powered-by"), null);
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("cache-control"), "no-store");
  assert.equal(headers.get("keep-alive"), "timeout=75", "proxies close idle connections first, never this server");
  assert.match(headers.get("content-security-policy"), /default-src 'none'/);
});

test("cookie is HttpOnly and Lax, and Secure in production", async (ctx) => {
  const server = await testServer({ production: true, origins: ["http://localhost:3000"] });
  ctx.after(() => server.close());
  const res = await new Client(server).send("POST", "/demo");
  const cookie = res.headers.getSetCookie()[0];
  for (const part of ["HttpOnly", "SameSite=Lax", "Secure", "Path=/", "Max-Age=86400"]) assert.ok(cookie.includes(part), part);
  assert.equal((await new Client(server).send("POST", "/demo", {}, { Origin: "http://localhost:3001" })).status, 403);
  assert.throws(() => loadConfig({ NODE_ENV: "production" }), /DATABASE_URL/);
  assert.throws(() => loadConfig({ NODE_ENV: "production", DATABASE_URL: "x" }), /APP_ORIGIN/);
});

test("rate limits on sign-in, registration and demo", async (ctx) => {
  const server = await testServer({ limits: { login: 3, address: 8, register: 2, demo: 1 } });
  ctx.after(() => server.close());
  const p = await person(server);
  const c = new Client(server);
  const login = async (email, password) => (await c.send("POST", "/auth/login", { email, password })).status;
  for (let i = 0; i < 3; i++) assert.equal(await login(p.user.email, "wrong"), 401);
  assert.equal(await login(p.user.email, "correct horse"), 429);
  assert.equal(await login("other@test.example", "x"), 401, "other accounts still work");
  for (let i = 0; i < 3; i++) await login(`n${i}@test.example`, "x");
  assert.equal(await login("fresh@test.example", "x"), 429, "one address can't try many accounts");
  await person(server);
  const third = await c.send("POST", "/auth/register", {});
  assert.deepEqual([third.status, third.body.error.code], [429, "TOO_MANY_TRIES"]);
  assert.ok(Number(third.headers.get("retry-after")) > 0);
  await c.ok("POST", "/demo");
  assert.equal((await c.send("POST", "/demo")).status, 429);
});

test("behind the web server and a proxy, limits count visitors and can't be dodged", async (ctx) => {
  // The API's own proxy is the socket's address here (loopback). It adds whoever called it to the end of the list.
  const web = "203.0.113.9";
  const statuses = async (trustProxy, chains) => {
    const server = await testServer({ trustProxy: loadConfig({ TRUST_PROXY: trustProxy }).trustProxy, limits: { login: 9, address: 9, register: 9, demo: 1 } });
    ctx.after(() => server.close());
    const got = [];
    for (const chain of chains) got.push((await new Client(server).send("POST", "/demo", {}, { "X-Forwarded-For": chain })).status);
    return got;
  };
  const visitors = [`198.51.100.1, ${web}`, `198.51.100.2, ${web}`, `198.51.100.2, ${web}`];
  const direct = ["198.51.100.3, 192.0.2.7", "198.51.100.4, 192.0.2.7", `198.51.100.5, ${web}, 192.0.2.7`];
  const [byAddress, byAddressDirect, byCount, byCountDirect] = await Promise.all([
    statuses(`loopback, ${web}`, visitors), statuses(`loopback, ${web}`, direct), statuses("1", visitors), statuses("1", direct)]);
  assert.deepEqual(byAddress, [200, 200, 429], "with the web server's address, every visitor has their own limit");
  assert.deepEqual(byAddressDirect, [200, 429, 429], "a direct caller can't choose an address");
  assert.deepEqual(byCount, [200, 429, 429], "with 1, all visitors share the web server's limit");
  assert.deepEqual(byCountDirect, [200, 429, 429]);
});

test("a failing database gives a plain answer and the server goes on", async (ctx) => {
  const server = await testServer();
  ctx.after(() => server.close());
  const log = ctx.mock.method(console, "error", () => {});
  const t = await team(server);
  const real = server.db.query;
  server.db.query = async () => { throw Object.assign(new Error("secret table broke"), { code: "42P01" }); };
  const res = await t.owner.send("GET", "/me");
  assert.deepEqual([res.status, res.body.error.code], [500, "INTERNAL"]);
  assert.ok(!JSON.stringify(res.body).includes("secret"));
  server.db.query = async () => { throw Object.assign(new Error("connect"), { code: "ECONNREFUSED" }); };
  assert.equal((await t.owner.send("GET", "/health")).status, 503);
  server.db.query = real;
  assert.ok(log.mock.callCount() >= 2, "the reason is in the log");
  assert.equal((await t.owner.send("GET", "/health")).status, 200);

  if (server.db.kind === "postgres") {
    // Cut every connection, idle and busy, the way a database restart does.
    const slow = server.db.tx((q) => q("SELECT pg_sleep(5)")).catch((err) => err);
    await new Promise((r) => setTimeout(r, 200));
    await server.sql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()");
    assert.ok((await slow) instanceof Error);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await addTask(t.member, t.list.id, "After the cut")).title, "After the cut");
  }
});

test("closing lets a running request finish before the database goes", async () => {
  const server = await testServer({ passwordCost: 15 }); // sign-in: a query, a slow comparison, then a transaction
  const p = await person(server);
  const socket = await p.socket();
  const order = [];
  let answered;
  const query = server.db.query;
  const reached = new Promise((resolve) => {
    server.db.query = (sql, params) => (/FROM tickln.users WHERE email/.test(sql) && resolve(), query(sql, params));
  });
  const login = p.send("POST", "/auth/login", { email: p.user.email, password: "correct horse" }).then((r) => (order.push("answer"), (answered = Date.now()), r));
  await reached;
  assert.deepEqual(order, [], "the request is still running");
  const closed = Promise.all([server.close(), server.close()]).then(() => order.push("closed"));
  const [res] = await Promise.all([login, closed]);
  assert.equal(res.status, 200);
  assert.deepEqual(order, ["answer", "closed"]);
  assert.ok(Date.now() - answered < 2000, "no waiting for idle connections");
  await assert.rejects(fetch(`${server.url}/api/health`));
  socket.close();
});

test("old people and tickets are copied once, the old tables stay as they were", async (ctx) => {
  const hash = await bcrypt.hash("oldpass", 5);
  let before;
  const dump = async (db) => JSON.stringify([
    (await db.query("SELECT * FROM public.users ORDER BY id")).rows, (await db.query("SELECT * FROM public.tickets ORDER BY id")).rows,
    (await db.query("SELECT * FROM public.workspaces ORDER BY id")).rows]);
  const server = await testServer({
    prepare: async (db) => {
      const schema = await readFile(new URL("fixtures/old-schema.sql", import.meta.url), "utf8");
      await db.tx((q) => q.exec(schema));
      await db.query(`INSERT INTO public.users (username, email, password, is_deleted) VALUES
        ('rosa', 'Rosa@old.example', $1, 0), ('gone', 'gone@old.example', $1, 1), ('rosa two', 'rosa@OLD.example', $1, 0)`, [hash]);
      await db.query(`INSERT INTO public.tickets (title, description, user_id, priority, end_at, is_deleted)
        SELECT 'Ticket ' || n, 'Text', 1, (ARRAY['High', 'low', 'whatever'])[n % 3 + 1], '2024-05-06 10:00', 0 FROM generate_series(1, 130) n`);
      await db.query(`INSERT INTO public.tickets (title, user_id, is_deleted) VALUES (NULL, 1, 0), ('Deleted', 1, 1), ('No owner', NULL, 0), ('Not theirs', 3, 0)`);
      before = await dump(db);
    },
  });
  ctx.after(() => server.close());
  const rosa = new Client(server);
  await rosa.ok("POST", "/auth/login", { email: "rosa@old.example", password: "oldpass" });
  const { workspaces: [space], user } = await rosa.ok("GET", "/me");
  assert.deepEqual([user.name, space.name, space.role], ["rosa", "rosa's workspace", "owner"]);
  const { boards: [board] } = await rosa.ok("GET", `/workspaces/${space.id}`);
  const seen = await rosa.ok("GET", `/boards/${board.id}`);
  assert.deepEqual(seen.tasks.map((x) => x.title), [...Array.from({ length: 130 }, (_, i) => `Ticket ${i + 1}`), "Untitled ticket"]);
  assert.deepEqual([seen.tasks[0].priority, seen.tasks[2].priority, seen.tasks[0].dueOn], ["low", "high", "2024-05-06"]);
  assert.deepEqual(seen.lists.filter((l) => l.finished).map((l) => l.name), ["Done"]);

  // Work goes on: copied tasks move, new ones line up behind them, and copying again adds only what is new.
  await rosa.ok("POST", `/tasks/${seen.tasks[5].id}/move`, { listId: seen.lists[0].id, afterId: null });
  await addTask(rosa, seen.lists[0].id, "New here");
  for (const i of [7, 8, 9]) {
    const last = (await rosa.ok("GET", `/boards/${board.id}`)).tasks.at(-1);
    await rosa.ok("POST", `/tasks/${seen.tasks[i].id}/move`, { listId: last.listId, afterId: last.id });
  }
  assert.deepEqual(await migrate(server.db), []);
  await copyOldData(server.db);
  assert.equal(await dump(server.db), before);
  await server.db.query("INSERT INTO public.tickets (title, user_id) VALUES ('Late', 1), ('Later', 1)");
  await copyOldData(server.db);
  await copyOldData(server.db);
  const titles = (await rosa.ok("GET", `/boards/${board.id}`)).tasks.map((x) => x.title);
  assert.equal(titles.length, 134);
  assert.equal(titles[0], "Ticket 6");
  assert.deepEqual(titles.slice(-6), ["New here", "Ticket 8", "Ticket 9", "Ticket 10", "Late", "Later"]);

  // Late tickets never land in an archived list, and open screens hear of them.
  const late = async (title) => {
    await server.db.query("INSERT INTO public.tickets (title, user_id) VALUES ($1, 1)", [title]);
    const old = await dump(server.db);
    const { seq } = await rosa.ok("GET", `/boards/${board.id}`);
    await copyOldData(server.db);
    assert.equal(await dump(server.db), old, "the old tables are only read");
    const { lists, tasks } = await rosa.ok("GET", `/boards/${board.id}`);
    const task = tasks.find((x) => x.title === title);
    const { events } = await rosa.ok("GET", `/boards/${board.id}?since=${seq}`);
    assert.deepEqual(events.at(-1).task, task);
    return [lists.find((l) => l.id === task.listId).name, events.map((e) => e.type)];
  };
  await rosa.ok("PATCH", `/lists/${seen.lists[0].id}`, { archived: true });
  assert.deepEqual(await late("After archiving"), ["In progress", ["task"]]);
  for (const list of seen.lists.slice(1)) await rosa.ok("PATCH", `/lists/${list.id}`, { archived: true });
  assert.deepEqual(await late("Nothing open"), ["To do", ["list", "task"]]);
  await rosa.ok("POST", `/boards/${board.id}/lists`, { name: "Placed after it" });
});

test("the first old schema with first and last names is copied too", async (ctx) => {
  const server = await testServer({
    prepare: (db) => db.tx((q) => q.exec(`
      CREATE TABLE public.users (id serial PRIMARY KEY, first_name varchar(255), last_name varchar(255), email varchar(255), password varchar(255), is_deleted smallint DEFAULT 0);
      CREATE TABLE public.tickets (id serial PRIMARY KEY, title varchar(255), user_id int, is_deleted smallint DEFAULT 0);
      INSERT INTO public.users (first_name, last_name, email, password) VALUES ('Ana', 'Reis', 'ana@old.example', 'x');`)),
  });
  ctx.after(() => server.close());
  assert.deepEqual(await server.sql("SELECT name FROM tickln.users"), [{ name: "Ana Reis" }]);

  // A board that a later copy makes has its list for finished work; a choice made on an older board stays.
  const marked = () => server.sql(`SELECT u.name, l.name AS list FROM tickln.lists l JOIN tickln.boards b ON b.id = l.board_id
    JOIN tickln.members m ON m.workspace_id = b.workspace_id JOIN tickln.users u ON u.id = m.user_id WHERE l.finished ORDER BY u.name`);
  await server.sql("INSERT INTO public.tickets (title, user_id) VALUES ('Old', 1)");
  await copyOldData(server.db);
  assert.deepEqual(await marked(), [{ name: "Ana Reis", list: "Done" }]);
  await server.sql("UPDATE tickln.lists SET finished = false");
  await server.sql("INSERT INTO public.users (first_name, last_name, email, password) VALUES ('Bo', 'Lund', 'bo@old.example', 'x')");
  await server.sql("INSERT INTO public.tickets (title, user_id) VALUES ('Older', 1), ('His', 2)");
  await copyOldData(server.db);
  assert.deepEqual(await marked(), [{ name: "Bo Lund", list: "Done" }]);
});

test("a local database survives a restart and refuses a second process", async (ctx) => {
  const dir = await mkdtemp(path.join(tmpdir(), "tickln-"));
  ctx.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const options = { databaseUrl: null, pgliteDir: path.join(dir, "db") };
  const files = (await readdir(new URL("../migrations", import.meta.url))).sort();
  let db = await openDb(options);
  assert.deepEqual(await migrate(db), files);
  await db.close();
  db = await openDb(options);
  assert.deepEqual(await migrate(db), []);
  await db.close();
  const { writeFile } = await import("node:fs/promises");
  await writeFile(`${options.pgliteDir}.lock`, String(process.ppid));
  await assert.rejects(openDb(options), /in use by process/);
});
