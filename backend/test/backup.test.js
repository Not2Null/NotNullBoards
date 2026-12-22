import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import pg from "pg";
import { backup, countRows, libpqEnv, programEnv, restore, startNewCount, versionOf } from "../src/backup.js";
import { openDb } from "../src/db.js";
import { addTask, Client, freshDatabase, team, testServer } from "./helpers.js";

const postgres = Boolean(process.env.DATABASE_URL_TEST);

/** pg_dump isn't part of the PostgreSQL that npm installs. Where TICKLN_NEEDS_PG_DUMP is set (CI), it must be there. */
async function dumps() {
  if (!postgres) return false;
  if (process.env.TICKLN_NEEDS_PG_DUMP) return true;
  const db = await openDb({ databaseUrl: process.env.DATABASE_URL_TEST });
  const server = Number((await db.query("SHOW server_version_num").finally(db.close)).rows[0].server_version_num) / 10_000;
  return versionOf("pg_dump").then((program) => program >= Math.floor(server), () => false);
}
const canDump = await dumps();

test("the address of the database reaches pg_dump without its password being an argument", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "tickln-backup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const ca = path.join(dir, "ca.pem");
  await writeFile(ca, "a certificate"); // the client reads it at once
  assert.deepEqual(libpqEnv("postgres://us%40er:p%2Fw@db.example:6543/tick%20ln?sslmode=no-verify&channel_binding=require"),
    { PGHOST: "db.example", PGPORT: "6543", PGUSER: "us@er", PGPASSWORD: "p/w", PGDATABASE: "tick ln", PGSSLMODE: "require", PGCHANNELBINDING: "require" });
  assert.deepEqual(libpqEnv("postgres://me@[::1]/x"), { PGHOST: "::1", PGPORT: "5432", PGUSER: "me", PGDATABASE: "x" });
  assert.equal(libpqEnv("postgres://me@db.example/x?sslmode=verify-full").PGSSLROOTCERT, "system");
  assert.equal(libpqEnv(`postgres://me@db.example/x?sslmode=verify-full&sslrootcert=${encodeURIComponent(ca)}`).PGSSLROOTCERT, ca);
});

test("a backup is as strict about the server as the app", () => {
  const strict = (query) => {
    const { PGSSLMODE, PGSSLROOTCERT } = libpqEnv(`postgres://me@db.example/x${query}`);
    return [PGSSLMODE, PGSSLROOTCERT];
  };
  for (const query of ["?sslmode=require", "?sslmode=prefer", "?sslmode=verify-ca", "?ssl=true", "?sslmode=disable&sslmode=verify-full"]) assert.deepEqual(strict(query), ["verify-full", "system"], query);
  for (const query of ["?sslmode=no-verify", "?uselibpqcompat=true&sslmode=require"]) assert.deepEqual(strict(query), ["require", undefined], query);
  assert.deepEqual([strict(""), strict("?sslmode=disable")], [[undefined, undefined], ["disable", undefined]]);
});

test("what the environment says about another database doesn't reach pg_dump", () => {
  const env = programEnv("postgres://me:pw@one.example/app", { PATH: "/bin", PGHOSTADDR: "192.0.2.1", PGSERVICE: "other", PgHost: "two.example", PGOPTIONS: "-c x=y", PGPASSFILE: "/pass" });
  assert.deepEqual(env, { PATH: "/bin", PGPASSFILE: "/pass", PGHOST: "one.example", PGPORT: "5432", PGUSER: "me", PGPASSWORD: "pw", PGDATABASE: "app" });
});

test("a backup goes where the app goes, however the address is written", () => {
  for (const url of [
    "postgres://me:pw@one.example:5433/app",
    "postgres://me:pw@one.example/app?host=two.example",
    "postgres://me:pw@one.example:5433/app?port=6000",
    "postgres://me:pw@one.example:5433/app?host=two.example&port=6000&host=three.example",
    "postgres://me:pw@one.example/app?user=other&password=secret&database=elsewhere&dbname=elsewhere",
    "postgres://me:pw@/app?host=/var/run/postgresql",
    "postgres://me:pw@%2Fvar%2Frun%2Fpostgresql/app",
    "postgres://me:pw@one.example/a%2Fb",
    "postgres://me:pw@one.example",
    "postgres:///app",
  ]) {
    const app = new pg.Client({ connectionString: url });
    const env = libpqEnv(url);
    assert.deepEqual([env.PGHOST, env.PGPORT, env.PGUSER, env.PGPASSWORD, env.PGDATABASE],
      [app.host, String(app.port), app.user, app.password ?? undefined, app.database], url);
  }
});

test("the command says what is missing", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "tickln-backup-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const say = (args, env) => new Promise((resolve) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL("../src/backup.js", import.meta.url)), ...args],
      { env: { ...process.env, DATABASE_URL: "", DATABASE_URL_DIRECT: "", INIT_CWD: dir, PG_BIN: dir, ...env } });
    let text = "";
    child.stderr.on("data", (d) => (text += d));
    child.once("close", (code) => resolve({ code, text }));
  });
  const nowhere = { DATABASE_URL: "postgres://me:secret@127.0.0.1:1/none" };
  const answers = await Promise.all([say(["backup"]), say(["backup"], nowhere), say(["restore"], nowhere), say(["restore", "gone.dump"], nowhere)]);
  assert.deepEqual(answers.map((a) => a.code), [1, 1, 1, 1]);
  for (const [i, words] of [/Set DATABASE_URL/, /pg_dump wasn't found/, /Say which file/, /There is no file .*gone\.dump/].entries()) assert.match(answers[i].text, words);
  assert.doesNotMatch(answers.map((a) => a.text).join(), /secret/);
});

test("restoring refuses a database that has something in it", { skip: !postgres && "needs PostgreSQL" }, async (t) => {
  const server = await testServer();
  t.after(() => server.close());
  await team(server, []);
  const before = await countRows((sql) => server.db.query(sql));
  await assert.rejects(restore(server.db.directUrl, fileURLToPath(import.meta.url)), /isn't empty/);
  assert.deepEqual(await countRows((sql) => server.db.query(sql)), before);
});

test("a migration may take longer than a request", { skip: !postgres && "needs PostgreSQL" }, async (t) => {
  const target = await freshDatabase();
  const db = await openDb({ ...target.config, queryTimeout: 200 });
  t.after(() => db.close().then(target.drop));
  await db.query(`ALTER DATABASE ${new URL(target.config.databaseUrl).pathname.slice(1)} SET statement_timeout = 200`); // as some hosts do
  await assert.rejects(db.query("SELECT pg_sleep(0.6)"), /timeout/i);
  await db.patient((q) => q("SELECT pg_sleep(0.6)"));
});

test("after a restore, a browser that knew more reads the whole board", async (t) => {
  const server = await testServer();
  t.after(() => server.close());
  const { owner, board, list } = await team(server, []);
  const task = await addTask(owner, list.id, "Kept");
  const { seq } = await owner.ok("GET", `/boards/${board.id}`);
  await server.db.tx(startNewCount);
  for (const known of [seq, seq + 5]) {
    const answer = await owner.ok("GET", `/boards/${board.id}?since=${known}`);
    assert.deepEqual([answer.events, answer.tasks.map((x) => x.id)], [undefined, [task.id]]);
    assert.ok(answer.seq > known);
  }
  const next = await addTask(owner, list.id, "New");
  const { events } = await owner.ok("GET", `/boards/${board.id}?since=${seq + 1_000_000}`);
  assert.deepEqual(events.map((e) => e.task.id), [next.id]);
});

test("a backup comes back whole: every row, the old tables, and people can sign in and work", { skip: !canDump && "needs pg_dump, runs in CI" }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "tickln-backup-"));
  const server = await testServer({
    prepare: async (db) => {
      const schema = await readFile(new URL("fixtures/old-schema.sql", import.meta.url), "utf8");
      await db.tx((q) => q.exec(schema));
      await db.query("INSERT INTO public.users (username, email, password) VALUES ('rosa', 'rosa@old.example', $1)", [await bcrypt.hash("oldpass", 4)]);
      await db.query("INSERT INTO public.tickets (title, user_id) VALUES ('From before', 1)");
    },
  });
  const target = await freshDatabase();
  t.after(async () => {
    await server.close();
    await target.drop();
    await rm(dir, { recursive: true, force: true });
  });
  const { owner, member, board, list, done } = await team(server);
  const [first, second] = [await addTask(owner, list.id, "أول مهمة"), await addTask(owner, list.id, "Second")];
  await owner.ok("POST", `/tasks/${first.id}/comments`, { body: "It’s “fine”\nüber alles 🎉" });
  await owner.ok("POST", `/tasks/${second.id}/move`, { listId: done.id, afterId: null });

  const file = path.join(dir, "all.dump");
  assert.ok((await backup(server.db.directUrl, file)) > 1000);
  await assert.rejects(backup(server.db.directUrl, file), /there already/);
  await addTask(owner, list.id, "After the backup");
  assert.deepEqual(await readdir(dir), ["all.dump"]);

  // A file that is cut off leaves the new database empty.
  const whole = await readFile(file);
  await writeFile(path.join(dir, "half.dump"), whole.subarray(0, whole.length * 0.8));
  await assert.rejects(restore(target.config.databaseUrl, path.join(dir, "half.dump")), /pg_restore failed/);

  const before = await countRows((sql) => server.db.query(sql));
  // Written so that somebody who only looks at the front would go elsewhere.
  const other = new URL(target.config.databaseUrl);
  other.searchParams.set("host", other.hostname);
  other.searchParams.set("port", other.port);
  Object.assign(other, { hostname: "nowhere.invalid", port: "1" });
  const counts = await restore(other.href, file);
  // One task fewer, with its event and its line in the history; and nobody is signed in.
  const expected = { ...before };
  for (const table of ["tasks", "events", "activity"]) expected[`tickln.${table}`] -= 1;
  for (const table of ["sessions", "mail_links", "presence", "processes", "rate_limits"]) expected[`tickln.${table}`] = 0;
  assert.deepEqual({ ...counts, "tickln.mutations": null }, { ...expected, "tickln.mutations": null });
  assert.ok(before["tickln.sessions"] > 0 && counts["public.tickets"] === 1);

  const db = await openDb(target.config);
  const second2 = await testServer({ db, prepare: undefined });
  t.after(() => second2.close());
  assert.equal((await new Client({ url: second2.url, cookie: "" }).send("GET", "/me")).status, 401);
  const again = new Client(second2);
  await again.ok("POST", "/auth/login", { email: member.user.email, password: "correct horse" });
  const seen = await again.ok("GET", `/boards/${board.id}`);
  assert.deepEqual(seen.tasks.map((x) => [x.title, x.listId]).sort(), [["Second", done.id], ["أول مهمة", list.id]].sort());
  assert.equal((await addTask(again, list.id, "Life goes on")).number, 3);
  const rosa = new Client(second2);
  await rosa.ok("POST", "/auth/login", { email: "rosa@old.example", password: "oldpass" });
});
