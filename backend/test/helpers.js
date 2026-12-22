import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { io as connect } from "socket.io-client";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { startServer } from "../src/server.js";

export const ORIGIN = "http://localhost:3000";

/** PGlite in memory, or a fresh database on DATABASE_URL_TEST that is dropped afterwards. */
export async function freshDatabase() {
  const base = process.env.DATABASE_URL_TEST;
  if (!base) return { config: { databaseUrl: null, pgliteDir: null }, drop: async () => {} };
  const name = `tickln_test_${randomBytes(6).toString("hex")}`;
  const admin = async (sql) => {
    const client = new pg.Client({ connectionString: base });
    await client.connect();
    await client.query(sql).finally(() => client.end());
  };
  await admin(`CREATE DATABASE ${name}`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  return { config: { databaseUrl: url.href, pgliteDir: null }, drop: () => admin(`DROP DATABASE ${name} WITH (FORCE)`) };
}

export async function testServer({ prepare, ...overrides } = {}) {
  const database = await freshDatabase();
  const db = await openDb(database.config);
  await prepare?.(db);
  const dir = path.join(tmpdir(), `tickln-mail-${randomUUID()}`);
  const server = await startServer({ ...loadConfig({}), db, port: 0, passwordCost: 10, logRequests: false, mail: { from: "Tickln <t@test.example>", dir }, ...overrides });
  const close = server.close;
  let closed;
  server.close = () => (closed ??= close().then(() => rm(dir, { recursive: true, force: true })).then(database.drop));
  /** The messages to one address, oldest first: { subject, text, link }. */
  server.mailsTo = async (address) => {
    const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".txt")).sort();
    const all = await Promise.all(files.map((f) => readFile(path.join(dir, f), "utf8")));
    return all.filter((m) => m.startsWith(`To: ${address}\n`)).map((text) => ({ text, subject: /^Subject: (.*)$/m.exec(text)[1], link: /https?:\S+/.exec(text)?.[0] }));
  };
  server.sql = async (sql, params) => (await server.db.query(sql, params)).rows;
  return server;
}

/** One browser: keeps its cookie and answers { status, body }. */
export class Client {
  constructor(server) {
    this.url = server.url;
    this.cookie = "";
  }
  async send(method, path, body, headers = {}) {
    const res = await fetch(`${this.url}/api${path}`, {
      method,
      headers: { ...(method !== "GET" && { "Content-Type": "application/json", Origin: ORIGIN }), Cookie: this.cookie, ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie()[0];
    if (set) this.cookie = set.split(";")[0];
    const raw = await res.text();
    return { status: res.status, body: raw ? JSON.parse(raw) : undefined, headers: res.headers };
  }
  /** Opens an invitation link and joins. */
  join(token) { return this.send("POST", "/invites/join", { token }); }
  /** Sends and expects success; returns the body. */
  async ok(method, path, body, headers) {
    const res = await this.send(method, path, body, headers);
    if (res.status >= 300) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  }
  async socket() {
    const socket = connect(this.url, { extraHeaders: { Cookie: this.cookie, Origin: ORIGIN }, transports: ["websocket"], forceNew: true, reconnectionDelay: 50 });
    await Promise.race([once(socket, "connect"), once(socket, "connect_error").then(([err]) => { socket.close(); throw err; })]);
    return socket;
  }
}

export async function person(server, name = "Person") {
  const client = new Client(server);
  client.user = (await client.ok("POST", "/auth/register", { name, email: `${name.toLowerCase()}.${randomUUID()}@test.example`, password: "correct horse" })).user;
  return client;
}

/** An owner's workspace with one board, two lists, and one extra person per role. */
export async function team(server, roles = ["member", "viewer"]) {
  const owner = await person(server, "Owner");
  const { workspace } = await owner.ok("POST", "/workspaces", { name: "Team" });
  const { board } = await owner.ok("POST", `/workspaces/${workspace.id}/boards`, { name: "Board" });
  const { list } = await owner.ok("POST", `/boards/${board.id}/lists`, { name: "To do" });
  const { list: done } = await owner.ok("POST", `/boards/${board.id}/lists`, { name: "Done" });
  const people = { owner };
  for (const role of roles) people[role] = await join(server, owner, workspace.id, role);
  return { ...people, workspace, board, list, done };
}

export async function join(server, owner, workspaceId, role) {
  const client = await person(server, role);
  const { invite } = await owner.ok("POST", `/workspaces/${workspaceId}/invites`, { role });
  await client.ok("POST", "/invites/join", { token: invite.token });
  return client;
}

export const addTask = async (client, listId, title) => (await client.ok("POST", `/lists/${listId}/tasks`, { title })).task;

/**
 * Sends requests while something else holds a row they need, so that they really wait for each other when it lets go.
 * With `gap` they line up in the order they are given, at least that many milliseconds apart: PostgreSQL says when one is waiting.
 * (PGlite does one thing after the other; there it only checks the order in which they were sent.)
 */
export async function overlap(server, table, id, requests, gap = 0) {
  const sent = [];
  const waiting = async () => (await server.sql("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))[0].n;
  const holding = server.db.tx(async (q) => {
    await q(`SELECT 1 FROM tickln.${table} WHERE id = $1 FOR UPDATE`, [id]);
    for (const send of requests) {
      sent.push(send());
      if (gap) await new Promise((r) => setTimeout(r, gap));
      if (gap && server.db.kind === "postgres") await until(async () => (await waiting()) >= sent.length, "the request to wait in line");
    }
    await new Promise((r) => setTimeout(r, 150));
  });
  await holding;
  return Promise.all(sent);
}

/** Lets a test hold statements back, make one fail or swallow one. They are chosen by words that occur in them. */
export function interfere(db) {
  const rules = new Set();
  const held = new Set();
  const through = (run) => async (text, params) => {
    const rule = [...rules].find((r) => text.includes(r.words));
    return rule ? rule.act(() => run(text, params)) : run(text, params);
  };
  const { query, tx } = db;
  db.query = through(query);
  db.tx = (fn) => tx((q) => fn(Object.assign(through(q), { exec: q.exec })));
  const once = (words, act) => {
    const rule = { words, happened: false, act() {
      rules.delete(rule);
      rule.happened = true;
      return act();
    } };
    rules.add(rule);
    return rule;
  };
  return {
    fail: (words) => once(words, () => { throw new Error("Made to fail by the test"); }),
    swallow: (words) => once(words, () => ({ rows: [] })),
    /** Every such statement waits until `release`. With `late` it has run already and only its answer waits. */
    hold(words, { late = false } = {}) {
      const [reached, free] = [Promise.withResolvers(), Promise.withResolvers()];
      const rule = { words, async act(run) {
        const early = late ? await run() : null;
        reached.resolve();
        await free.promise;
        return late ? early : run();
      } };
      rules.add(rule);
      const release = () => (rules.delete(rule), free.resolve());
      held.add(release);
      return { reached: reached.promise, release };
    },
    /** Lets everything go on, so that a server can close. */
    stop() {
      rules.clear();
      held.forEach((release) => release());
    },
  };
}

export async function until(check, what = "condition", longest = 8000) {
  const end = Date.now() + longest;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}
