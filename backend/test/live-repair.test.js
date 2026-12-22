// What live updates and presence do when a read fails, or when something changes in the middle of putting things right.
// Statements are held back or made to fail by their words, so nothing here depends on how fast the computer is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb } from "../src/db.js";
import { addTask, Client, interfere, join, person, team, testServer, until } from "./helpers.js";

const skip = process.env.DATABASE_URL_TEST ? false : "PGlite is for one process and has no LISTEN";
const EVENTS = "SELECT seq, payload FROM tickln.events";
const BEAT = "UPDATE tickln.processes";

/** A server whose statements can be disturbed, as `server.disturb`. With `beside` it shares the database of that server, as a second process. */
async function start(ctx, { beside, ...options } = {}) {
  let disturb;
  const db = beside && (await openDb({ databaseUrl: beside.db.directUrl }));
  if (db) disturb = interfere(db);
  const server = await testServer(db ? { ...options, db } : { ...options, prepare: (own) => void (disturb = interfere(own)) });
  ctx.after(() => (disturb.stop(), server.close()));
  return Object.assign(server, { disturb });
}
/** The second process closes first (`after` runs in the order it was asked for), because the first one drops the database. */
async function two(ctx, options) {
  const order = [];
  const a = await start({ after: (close) => order.push(close) }, options);
  const b = await start({ after: (close) => order.unshift(close) }, { ...options, beside: a });
  ctx.after(async () => { for (const close of order) await close(); });
  return [a, b];
}
const on = (client, server) => Object.assign(new Client(server), { cookie: client.cookie, user: client.user });

async function screen(ctx, client, boardId) {
  const socket = await client.socket();
  ctx.after(() => socket.close());
  const s = { socket, events: [], people: [], seen: [], news: [] };
  socket.on("event", (e) => s.events.push(e));
  socket.on("presence", (m) => { if (m.boardId === s.boardId) s.seen.push((s.people = m.userIds)); });
  for (const name of ["workspace", "removed", "updates"]) socket.on(name, (m) => s.news.push([name, m.workspaceId ?? m.unread]));
  s.open = async (id) => {
    if (s.boardId) socket.emit("board:leave", { boardId: s.boardId });
    s.boardId = id;
    const ack = await socket.emitWithAck("board:join", { boardId: id });
    assert.equal(ack.ok, true);
  };
  await s.open(boardId);
  return s;
}
const cutListen = (server) => server.sql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'tickln-listen' AND datname = current_database()");
const titles = (s) => s.events.map((e) => e.task?.title);

test("new events that couldn't be read are read again, without waiting for the next change", async (ctx) => {
  const server = await start(ctx, { heartbeatMs: 200 });
  const t = await team(server, []);
  const s = await screen(ctx, t.owner, t.board.id);
  const failed = server.disturb.fail(EVENTS);
  await addTask(t.owner, t.list.id, "Only once");
  await until(() => failed.happened, "the read to fail");
  await until(() => titles(s).includes("Only once"), "the task to turn up", 4000);
  await addTask(t.owner, t.list.id, "Next");
  await until(() => titles(s).includes("Next"));
  assert.deepEqual(titles(s), ["Only once", "Next"]);
});

test("a number of updates that couldn't be counted is counted again", async (ctx) => {
  const server = await start(ctx);
  const t = await team(server, ["member"]);
  const s = await screen(ctx, t.member, t.board.id);
  const task = await addTask(t.owner, t.list.id, "Yours");
  const failed = server.disturb.fail("FROM tickln.updates");
  await t.owner.ok("PATCH", `/tasks/${task.id}`, { version: 1, assigneeIds: [t.member.user.id] });
  await until(() => failed.happened, "the count to fail");
  await until(() => s.news.some(([name, n]) => name === "updates" && n === 1), "the number", 4000);
});

test("catching up after a break is repeated when it fails", { skip }, async (ctx) => {
  const [a, b] = await two(ctx);
  const t = await team(a, ["member"]);
  const s = await screen(ctx, on(t.member, b), t.board.id);
  const lost = a.disturb.swallow("pg_notify"); // what is said while nobody listens never arrives
  await addTask(t.owner, t.list.id, "Said to nobody");
  assert.ok(lost.happened);
  const failed = b.disturb.fail("SELECT token_hash FROM tickln.sessions");
  await cutListen(a);
  await until(() => failed.happened, "catching up to fail");
  await until(() => titles(s).includes("Said to nobody"), "what was missed", 4000);
});

test("switching boards while the process catches up keeps the new board live", { skip }, async (ctx) => {
  const server = await start(ctx);
  const t = await team(server, []);
  const { board, lists } = await t.owner.ok("POST", `/workspaces/${t.workspace.id}/boards`, { name: "Second", lists: [{ name: "First list" }] });
  const s = await screen(ctx, t.owner, t.board.id);
  const held = server.disturb.hold("SELECT id, workspace_id FROM tickln.boards");
  await cutListen(server);
  await held.reached;
  await s.open(board.id);
  s.news.length = 0;
  held.release();
  await until(() => s.news.some(([name]) => name === "workspace"), "the process to have caught up");
  await addTask(t.owner, lists[0].id, "On the second board");
  await until(() => titles(s).includes("On the second board"), "the change on the new board", 3000);
});

test("a board that was opened stays open when catching up for it fails", { skip }, async (ctx) => {
  const server = await start(ctx);
  const t = await team(server, ["member"]);
  const first = await screen(ctx, t.member, t.board.id);
  const socket = await t.owner.socket();
  ctx.after(() => socket.close());
  const events = [];
  socket.on("event", (e) => events.push(e.task?.title));
  const held = server.disturb.hold("SELECT id AS board_id FROM tickln.boards");
  const answer = socket.emitWithAck("board:join", { boardId: t.board.id });
  await held.reached;
  first.news.length = 0;
  await cutListen(server);
  await until(() => first.news.some(([name]) => name === "workspace"), "the process to have caught up");
  const failed = server.disturb.fail("SELECT token_hash FROM tickln.sessions");
  held.release();
  assert.equal((await answer).ok, true);
  await until(() => failed.happened, "catching up to fail");
  await new Promise((r) => setTimeout(r, 50));
  await addTask(t.owner, t.list.id, "Still live");
  await until(() => events.includes("Still live"), "the change on the open board", 3000);
});

test("joining or leaving a workspace while the process catches up counts", { skip }, async (ctx) => {
  const server = await start(ctx);
  const [t, other, third] = [await team(server, ["member"]), await team(server, []), await person(server)];
  await third.ok("GET", "/me");
  const s = await screen(ctx, t.member, t.board.id);
  await until(async () => {
    await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}`, { name: "Team" });
    return s.news.length > 0;
  }, "the socket to be in its workspace");
  const { invite } = await other.owner.ok("POST", `/workspaces/${other.workspace.id}/invites`, { role: "member" });

  // The list of members is read, and before it is used one workspace is joined and the other left.
  const held = server.disturb.hold("SELECT user_id, workspace_id FROM tickln.members", { late: true });
  await cutListen(server);
  await held.reached;
  await t.member.ok("POST", "/invites/join", { token: invite.token });
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  await until(() => s.news.some(([name, id]) => name === "removed" && id === t.workspace.id), "the removal");
  s.news.length = 0;
  held.release();
  await until(() => s.news.some(([name, id]) => name === "workspace" && id === other.workspace.id), "the process to have caught up", 3000).catch(() => {});
  assert.deepEqual(s.news.filter(([name]) => name === "removed"), [], "nobody is told to leave what they have just joined");
  s.news.length = 0;
  await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}`, { name: "Not for them" });
  await other.owner.ok("PATCH", `/workspaces/${other.workspace.id}`, { name: "For them" });
  await until(() => s.news.some(([name, id]) => name === "workspace" && id === other.workspace.id), "news of the new workspace", 3000);
  assert.deepEqual(s.news.filter(([, id]) => id === t.workspace.id), []);
});

/** One person on each of two processes, looking at the same board; and a third who isn't there yet. */
async function acrossTwo(ctx, options) {
  const [a, b] = await two(ctx, options);
  const t = await team(a, ["member", "viewer"]);
  const there = await screen(ctx, t.owner, t.board.id);
  const here = await screen(ctx, on(t.member, b), t.board.id);
  await until(() => [there, here].every((s) => s.people.length === 2), "both to see both");
  const [{ id }] = await a.sql("SELECT process_id AS id FROM tickln.presence WHERE user_ids ? $1", [t.owner.user.id]);
  const late = () => a.sql("UPDATE tickln.processes SET seen_at = now() - interval '1 hour' WHERE id = $1 /* by the test */", [id]);
  const third = () => screen(ctx, on(t.viewer, b), t.board.id);
  return { a, b, t, here, late, third, isBack: async () => (await b.sql("SELECT seen_at > now() - interval '1 minute' AS yes FROM tickln.processes WHERE id = $1", [id]))[0]?.yes };
}

test("a late heartbeat that arrives while another process clears up keeps its people on the board", { skip }, async (ctx) => {
  const { a, b, t, here, late, third, isBack } = await acrossTwo(ctx, { heartbeatMs: 1000 });
  const [beatA, beatB] = [a.disturb.hold(`${BEAT} SET seen_at = now() WHERE`), b.disturb.hold(BEAT)];
  await Promise.all([beatA.reached, beatB.reached]);
  await late();
  const clearing = b.disturb.hold("DELETE FROM tickln.processes");
  beatB.release();
  await clearing.reached;
  beatA.release();
  await until(isBack, "the late heartbeat");
  here.seen.length = 0;
  clearing.release();
  const next = b.disturb.hold(BEAT);
  await next.reached;
  next.release();
  await third();
  await until(() => here.people.length === 3, "all three", 4000);
  assert.ok(here.seen.every((ids) => ids.includes(t.owner.user.id)), "nobody was off the board in between");
});

test("people of a process whose heartbeat is late, but that wasn't cleared away, are still shown", { skip }, async (ctx) => {
  const { a, b, t, here, late, third } = await acrossTwo(ctx, { heartbeatMs: 1000 });
  const beats = [a.disturb.hold(`${BEAT} SET seen_at = now() WHERE`), b.disturb.hold("DELETE FROM tickln.pr")];
  await Promise.all(beats.map((x) => x.reached));
  await late();
  here.seen.length = 0;
  await third();
  await until(() => here.seen.length, "the new list");
  assert.ok(here.seen.every((ids) => ids.includes(t.owner.user.id)), "somebody who is there was left out");
  beats.forEach((x) => x.release());
});

test("a presence row that got lost comes back with the next heartbeat", { skip }, async (ctx) => {
  const { a, t, here } = await acrossTwo(ctx, { heartbeatMs: 300 });
  here.people = [];
  await a.sql("DELETE FROM tickln.presence WHERE user_ids ? $1", [t.owner.user.id]);
  await until(async () => (await a.sql("SELECT 1 FROM tickln.presence WHERE user_ids ? $1", [t.owner.user.id])).length, "the row", 4000);
  await until(() => here.people.includes(t.owner.user.id), "the person to be shown", 4000);
});

test("while the others can't be read, the people last known stay on the board", { skip }, async (ctx) => {
  const { b, t, here, third } = await acrossTwo(ctx, {});
  here.seen.length = 0;
  const failed = b.disturb.fail("SELECT p.user_ids");
  await third();
  await until(() => failed.happened && here.people.length === 3, "all three", 4000);
  assert.ok(here.seen.every((ids) => ids.includes(t.owner.user.id)), "somebody who is there was left out");
});

test("somebody who was removed gets nothing more, also when this process never heard of it", { skip }, async (ctx) => {
  const [a, b] = await two(ctx);
  const t = await team(a, ["member", "viewer", "admin"]);
  const [stays, removed, signedOut] = [await screen(ctx, on(t.admin, b), t.board.id), await screen(ctx, on(t.member, b), t.board.id), await screen(ctx, on(t.viewer, b), t.board.id)];
  await until(() => stays.people.length === 3, "all three");
  // The same as a connection that is dead without anybody noticing: the message is lost, and LISTEN looks healthy.
  const first = a.disturb.swallow("pg_notify");
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  const more = a.disturb.swallow("pg_notify");
  await t.viewer.ok("POST", "/auth/logout");
  assert.ok(first.happened && more.happened);
  const [before, listed] = [[removed.events.length, signedOut.events.length], [removed.seen.length, signedOut.seen.length]];
  await addTask(on(t.admin, b), t.list.id, "Not for everybody");
  await until(() => titles(stays).includes("Not for everybody"), "one's own change");
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([removed.events.length, signedOut.events.length], before);
  stays.socket.emit("board:leave", { boardId: t.board.id });
  await stays.open(t.board.id);
  await until(() => stays.people.join() === t.admin.user.id, "the list without them");
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual([removed.seen.length, signedOut.seen.length], listed, "nor who is there");
});

test("while LISTEN is away, changes made here show here at once", { skip }, async (ctx) => {
  const server = await start(ctx);
  const t = await team(server, []);
  const s = await screen(ctx, t.owner, t.board.id);
  const cutter = setInterval(() => cutListen(server).catch(() => {}), 10);
  ctx.after(() => clearInterval(cutter));
  await until(async () => (await t.owner.send("GET", "/health/ready")).body.live === false, "LISTEN to be away");
  await addTask(t.owner, t.list.id, "Mine");
  await until(() => titles(s).includes("Mine"), "the change", 3000);
  clearInterval(cutter);
});

test("a sign-out that couldn't be told to the other processes is told again", { skip }, async (ctx) => {
  const [a, b] = await two(ctx);
  const t = await team(a, []);
  const guest = await join(a, t.owner, t.workspace.id, "viewer");
  const s = await screen(ctx, on(guest, b), t.board.id);
  s.socket.io.reconnection(false);
  const failed = a.disturb.fail("pg_notify");
  await guest.ok("POST", "/auth/logout");
  assert.ok(failed.happened);
  await until(() => s.socket.disconnected, "the socket on the other process to end", 4000);
});
