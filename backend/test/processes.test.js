// Two API processes on one PostgreSQL, started the way a host starts them. Needs `npm run test:postgres`.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { connect as dial, createServer } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { io as connect } from "socket.io-client";
import { addTask, Client, freshDatabase, ORIGIN, person, team, until } from "./helpers.js";

const skip = process.env.DATABASE_URL_TEST ? false : "PGlite is for one process";
const BEAT = 400;
let database, sql, balancer;
const processes = [];

const freePort = () => new Promise((resolve) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

async function startProcess(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ["index.js"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: String(port), DATABASE_URL: database.config.databaseUrl, HEARTBEAT_MS: String(BEAT), ...env },
  });
  const p = { child, port, url: `http://127.0.0.1:${port}`, output: "", ended: once(child, "exit") };
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (p.output += d));
  processes.push(p);
  await until(() => {
    if (child.exitCode !== null) throw new Error(`The process ended: ${p.output}`);
    return fetch(`${p.url}/api/health`).then((r) => r.ok, () => false);
  }, "the process to answer", 30_000);
  return p;
}

/** What a host puts in front: each new connection goes to the next process that takes it. No sticky sessions. */
async function startBalancer(targets) {
  let turn = 0;
  const server = createServer((socket) => {
    const attempt = (left) => {
      const { port } = targets[turn++ % targets.length];
      const up = dial(port, "127.0.0.1");
      const failed = () => (left > 1 ? attempt(left - 1) : socket.destroy());
      up.once("error", failed);
      up.once("connect", () => {
        up.off("error", failed).on("error", () => socket.destroy()).on("close", () => socket.destroy());
        socket.on("close", () => up.destroy());
        socket.pipe(up).pipe(socket);
      });
    };
    socket.on("error", () => {});
    attempt(targets.length);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const on = (client, p) => Object.assign(new Client(p), { cookie: client.cookie, user: client.user });

/** One open screen: events in order, who is there, and other news. */
async function watch(client, boardId, url = client.url) {
  const socket = connect(url, { extraHeaders: { Cookie: client.cookie, Origin: ORIGIN }, transports: ["websocket"], forceNew: true, reconnectionDelay: 50, reconnectionDelayMax: 200 });
  const s = { socket, events: [], people: [], news: [], seq: null, joins: 0 };
  socket.on("event", (e) => s.events.push(e));
  socket.on("presence", (m) => (s.people = m.userIds));
  for (const name of ["workspace", "removed", "updates"]) socket.on(name, (m) => s.news.push([name, m.workspaceId ?? m.unread]));
  socket.on("connect", async () => {
    const ack = await socket.emitWithAck("board:join", { boardId });
    if (ack.ok) Object.assign(s, { seq: ack.seq, joins: s.joins + 1 });
  });
  await until(() => s.joins === 1, "the board to open");
  return s;
}

before(async () => {
  if (skip) return;
  database = await freshDatabase();
  const client = new pg.Client({ connectionString: database.config.databaseUrl });
  await client.connect();
  sql = Object.assign(async (text, params) => (await client.query(text, params)).rows, { end: () => client.end() });
  await startProcess(); // the first one alone makes the tables
  await startProcess();
  balancer = await startBalancer(processes);
});
after(async () => {
  if (skip) return;
  balancer?.close();
  processes.forEach((p) => p.child.kill());
  await Promise.all(processes.map((p) => p.ended));
  await sql?.end();
  await database?.drop();
});

test("a move on one process is seen on the other, in order, with presence and updates", { skip }, async () => {
  const [a, b] = processes;
  const t = await team(a);
  const mine = await watch(t.owner, t.board.id);
  const theirs = await watch(on(t.member, b), t.board.id);
  const both = [t.owner.user.id, t.member.user.id].sort();
  await until(() => [mine, theirs].every((s) => assertSame(s.people, both)), "both to see both");

  const task = await addTask(t.owner, t.list.id, "Across");
  await t.owner.ok("POST", `/tasks/${task.id}/move`, { listId: t.done.id, afterId: null });
  await until(() => theirs.events.length === 2);
  assert.deepEqual([theirs.events[1].type, theirs.events[1].task.listId], ["task", t.done.id]);

  // Both processes write to one board at once: every screen gets every number once, in order.
  const other = on(t.member, b);
  await Promise.all(Array.from({ length: 40 }, (_, i) => addTask(i % 2 ? t.owner : other, t.list.id, `T${i}`)));
  const { seq } = await t.owner.ok("GET", `/boards/${t.board.id}`);
  await until(() => [mine, theirs].every((s) => s.events.at(-1).seq === seq), "both to have everything");
  for (const s of [mine, theirs]) assert.deepEqual(s.events.map((e) => e.seq), Array.from({ length: s.events.length }, (_, i) => seq - s.events.length + 1 + i));

  await t.owner.ok("PATCH", `/tasks/${task.id}`, { version: 2, assigneeIds: [t.member.user.id] });
  await until(() => theirs.news.some(([name, n]) => name === "updates" && n === 1), "the number of updates");
  await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}`, { name: "Renamed" });
  await until(() => theirs.news.some(([name]) => name === "workspace"), "the news of the workspace");

  // Access ends on every process.
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  await until(() => theirs.news.some(([name]) => name === "removed"), "the removal");
  await until(() => assertSame(mine.people, [t.owner.user.id]), "the removed person to be gone");
  const seen = theirs.events.length;
  await addTask(t.owner, t.list.id, "Not for them");
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(theirs.events.filter((e) => e.task?.title === "Not for them").length, 0);
  assert.ok(theirs.events.length <= seen + 1);
  await t.member.ok("POST", "/auth/logout");
  await until(() => theirs.socket.disconnected, "signing out on one to end the socket on the other");
  for (const s of [mine, theirs]) s.socket.close();
});

test("tries are counted once for all processes", { skip }, async () => {
  const [a, b] = processes;
  const p = await person(a);
  // Locally 200 failed tries are allowed. The count is prepared, so that the last two go to different processes.
  await p.send("POST", "/auth/login", { email: p.user.email, password: "wrong" });
  await sql("UPDATE tickln.rate_limits SET hits = 199 WHERE hits < 199");
  const login = async (at) => (await new Client(at).send("POST", "/auth/login", { email: p.user.email, password: "wrong" })).status;
  assert.deepEqual([await login(a), await login(b)], [401, 429]);
  await sql("DELETE FROM tickln.rate_limits");
});

test("while LISTEN is cut nothing is lost: the process compares itself with the database when it is back", { skip }, async () => {
  const [a, b] = processes;
  const t = await team(a);
  const theirs = await watch(on(t.member, b), t.board.id);
  const viewer = await watch(on(t.viewer, b), t.board.id);
  const listeners = () => sql("SELECT pid FROM pg_stat_activity WHERE application_name = 'tickln-listen' AND datname = current_database()");
  assert.equal((await listeners()).length, 2);
  // Both listeners are kept away while things happen on process A, so only catching up can bring them to B.
  const cutter = setInterval(() => sql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'tickln-listen' AND datname = current_database()").catch(() => {}), 10);
  await new Promise((r) => setTimeout(r, 60));
  const before = theirs.events.length;
  const task = await addTask(t.owner, t.list.id, "Said while nobody listened");
  await t.owner.ok("POST", `/tasks/${task.id}/move`, { listId: t.done.id, afterId: null });
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.viewer.user.id}`);
  await t.viewer.ok("POST", "/auth/logout");
  assert.equal(theirs.events.length, before, "nothing got through");
  assert.equal(viewer.socket.connected, true);
  clearInterval(cutter);
  await until(() => theirs.events.length === before + 2, "what was missed");
  assert.deepEqual(theirs.events.slice(-2).map((e) => e.task.listId), [t.list.id, t.done.id]);
  await until(() => viewer.socket.disconnected, "the session that ended meanwhile");
  assert.match(b.output, /LISTEN connection is lost/);
  await until(async () => (await listeners()).length === 2);
  await addTask(t.owner, t.list.id, "Live again");
  await until(() => theirs.events.at(-1).task.title === "Live again");
  for (const s of [theirs, viewer]) s.socket.close();
});

test("a process is killed: its people move over, catch up, and don't stay on the board as ghosts", { skip }, async () => {
  const [a, b] = processes;
  const t = await team(a);
  const stays = await watch(on(t.owner, a), t.board.id);
  const other = await watch(on(t.viewer, b), t.board.id); // connected to B only and never comes back
  // This one goes through the balancer. It has to be on B when B dies.
  let moves;
  for (;;) {
    moves = await watch(t.member, t.board.id, balancer.url);
    const [row] = await sql(`SELECT count(*)::int AS n FROM tickln.presence p WHERE p.board_id = $1 AND p.user_ids ? $2 AND p.user_ids ? $3`, [t.board.id, t.member.user.id, t.viewer.user.id]);
    if (row.n) break;
    moves.socket.close();
    await until(() => !stays.people.includes(t.member.user.id));
  }
  await until(() => stays.people.length === 3, "all three on the board");
  other.socket.io.reconnection(false);
  b.child.kill("SIGKILL");
  await b.ended;
  const task = await addTask(t.owner, t.list.id, "Made while B was dying");
  await until(() => moves.joins === 2, "the browser to move over");
  const missed = await t.member.ok("GET", `/boards/${t.board.id}?since=${moves.events.at(-1)?.seq ?? 2}`);
  assert.ok(moves.events.some((e) => e.task?.id === task.id) || missed.events.some((e) => e.task?.id === task.id));
  await until(() => assertSame(stays.people, [t.owner.user.id, t.member.user.id].sort()), "the dead process's people to go");
  await addTask(t.owner, t.list.id, "After the move");
  await until(() => moves.events.at(-1)?.task.title === "After the move");
  assert.equal((await sql("SELECT count(*)::int AS n FROM tickln.processes"))[0].n, 1);
  for (const s of [stays, moves, other]) s.socket.close();
});

test("a line that swallows LISTEN is noticed and named", { skip }, async () => {
  // A transaction pooler accepts LISTEN and never delivers. Here the notification is taken off the channel instead.
  const { listen } = await import("../src/bus.js");
  const { openDb } = await import("../src/db.js");
  const db = await openDb(database.config);
  const said = [];
  const real = console.error;
  console.error = (...words) => said.push(words.join(" "));
  const deaf = { ...db, query: async (text, params) => (/pg_notify/.test(text) ? { rows: [] } : db.query(text, params)) };
  let back = 0;
  const bus = listen({ db: deaf, from: "deaf", pingMs: 50, onMessage() {}, onBack: () => (back += 1) });
  try {
    await bus.start();
    await until(() => back > 0);
    assert.ok(said.some((line) => line.includes("DATABASE_URL_DIRECT")));
  } finally {
    console.error = real;
    await bus.close();
    await db.close();
  }
});

function assertSame(x, y) {
  return JSON.stringify(x) === JSON.stringify(y);
}