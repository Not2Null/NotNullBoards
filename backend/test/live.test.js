import assert from "node:assert/strict";
import { get } from "node:http";
import { after, before, test } from "node:test";
import { addTask, Client, ORIGIN, person, team, testServer, until } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

/** A small screen that follows the contract: apply seq + 1, ignore older, fetch the gap otherwise. */
class Screen {
  seq = -1; lists = new Map(); tasks = new Map(); comments = new Map(); seen = []; other = []; presence = []; work = Promise.resolve();
  static async open(client, boardId) {
    const s = new Screen();
    Object.assign(s, { client, boardId, socket: await client.socket() });
    s.socket.on("event", (e) => s.enqueue(() => s.apply(e)));
    s.socket.on("presence", (p) => (s.presence = p.userIds));
    for (const name of ["workspace", "removed"]) s.socket.on(name, (m) => s.other.push([name, m.workspaceId]));
    s.socket.on("connect", () => s.enqueue(() => s.join()));
    await s.enqueue(() => s.join());
    return s;
  }
  enqueue(step) { return (this.work = this.work.then(step)); }
  async join() {
    const ack = await this.socket.emitWithAck("board:join", { boardId: this.boardId });
    assert.equal(ack.ok, true);
    if (ack.seq !== this.seq) await this.catchUp();
  }
  async catchUp() {
    const got = await this.client.ok("GET", `/boards/${this.boardId}${this.seq < 0 ? "" : `?since=${this.seq}`}`);
    if (got.events) return got.events.forEach((e) => this.take(e));
    this.lists = new Map(got.lists.map((l) => [l.id, l]));
    this.tasks = new Map(got.tasks.map((x) => [x.id, x]));
    this.seq = got.seq;
  }
  async apply(e) {
    if (e.seq > this.seq + 1) await this.catchUp();
    this.take(e);
  }
  take(e) {
    if (e.seq !== this.seq + 1) return;
    this.seq = e.seq;
    this.seen.push(e.seq);
    if (e.type === "task") this.tasks.set(e.task.id, { ...e.task });
    if (e.type === "list") this.lists.set(e.list.id, e.list);
    if (e.type === "comment") this.tasks.get(e.comment.taskId).commentCount = e.commentCount;
    if (e.type === "comment-removed") this.tasks.get(e.taskId).commentCount = e.commentCount;
  }
  view() {
    const at = (x, y) => (x.position < y.position ? -1 : 1);
    return [...this.lists.values()].filter((l) => !l.archived).sort(at).map((l) => [l.name,
      [...this.tasks.values()].filter((x) => x.listId === l.id && !x.archived).sort(at).map((x) => [x.title, x.version, x.commentCount, x.position])]);
  }
}

test("four screens, three of them go offline and come back: all end the same", async () => {
  const t = await team(server, ["member", "admin", "viewer"]);
  const people = [t.owner, t.member, t.admin, t.viewer];
  const tasks = [];
  for (let i = 0; i < 8; i++) tasks.push(await addTask(t.owner, t.list.id, `Task ${i}`));
  const screens = await Promise.all(people.map((p) => Screen.open(p, t.board.id)));
  const online = (n) => until(() => screens[0].presence.length === n, `${n} people on the board`);
  await online(4);

  const round = (n) => Promise.all(Array.from({ length: 24 }, async (_, i) => {
    const p = people[(i + n) % 3], task = tasks[(i * 3 + n) % 8], next = tasks[(i * 5 + n + 1) % 8];
    if (i % 6 === 5) return p.ok("POST", `/tasks/${task.id}/comments`, { body: `Note ${n}.${i}` });
    if (i % 6 === 4) return p.send("PATCH", `/tasks/${task.id}`, { version: 9999 - 9998, title: `Renamed ${n}.${i}` }); // may be stale
    return p.ok("POST", `/tasks/${task.id}/move`, { listId: i % 2 ? t.done.id : t.list.id, afterId: next.id === task.id ? null : next.id });
  }));

  await round(1);
  const away = screens.slice(1);
  away.forEach((s) => s.socket.disconnect());
  await online(1);
  const missedFrom = screens[1].seq;
  await round(2);
  await addTask(t.admin, t.done.id, "Made while three were away");
  // They return in the middle of more changes.
  const third = round(3);
  away.forEach((s) => s.socket.connect());
  await third;
  await online(4);

  const truth = await t.viewer.ok("GET", `/boards/${t.board.id}`);
  await until(() => screens.every((s) => s.seq === truth.seq), "all screens to catch up");
  assert.ok(truth.seq > missedFrom + 20);
  const fresh = new Screen();
  fresh.lists = new Map(truth.lists.map((l) => [l.id, l]));
  fresh.tasks = new Map(truth.tasks.map((x) => [x.id, x]));
  for (const s of screens) {
    assert.deepEqual(s.view(), fresh.view());
    assert.equal(new Set(s.seen).size, s.seen.length, "no event was applied twice");
    s.socket.close();
  }
});

test("rooms: no session, strangers and removed people get nothing", async () => {
  const t = await team(server);
  await assert.rejects(new Client(server).socket(), /UNAUTHENTICATED/);
  const stranger = await person(server, "Stranger");
  const spy = await stranger.socket();
  const heard = [];
  spy.onAny((name) => heard.push(name));
  assert.deepEqual(await spy.emitWithAck("board:join", { boardId: t.board.id }), { ok: false, code: "NOT_FOUND" });
  for (const bad of [null, {}, { boardId: 7 }, { boardId: "x'; --" }]) assert.equal((await spy.emitWithAck("board:join", bad)).ok, false);
  spy.emit("board:join"); // no ack, no message: must not hurt
  spy.emit("board:leave");

  const [mine, theirs] = [await Screen.open(t.owner, t.board.id), await Screen.open(t.member, t.board.id)];
  await until(() => mine.presence.length === 2);
  const task = await addTask(t.owner, t.list.id, "Seen by both");
  await t.owner.ok("PATCH", `/tasks/${task.id}`, { version: 1, assigneeIds: [t.member.user.id] });
  await until(() => theirs.seq === 4);
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}/members/${t.member.user.id}`);
  await until(() => theirs.other.some(([n]) => n === "removed"));
  await until(() => mine.seq === 5);
  assert.deepEqual(mine.tasks.get(task.id).assigneeIds, [], "a removed person is taken off the tasks");
  await addTask(t.owner, t.list.id, "Private again");
  await until(() => mine.seq === 6 && mine.presence.length === 1);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(theirs.seen.at(-1), 4);
  assert.equal((await theirs.socket.emitWithAck("board:join", { boardId: t.board.id })).ok, false);
  assert.deepEqual(heard, []);
  for (const s of [spy, mine.socket, theirs.socket]) s.close();
});

test("workspace news reaches members, sign-out closes the socket, deletion empties the rooms", async () => {
  const t = await team(server);
  const socket = await t.member.socket();
  const news = [];
  socket.onAny((name, m) => news.push(`${name} ${m.workspaceId}`));
  await until(async () => {
    await t.owner.ok("PATCH", `/workspaces/${t.workspace.id}`, { name: "Renamed" });
    return news.includes(`workspace ${t.workspace.id}`);
  });
  const viewer = await t.viewer.socket();
  await t.viewer.ok("POST", "/auth/logout");
  await until(() => viewer.disconnected, "the socket to close with the session");
  viewer.close();
  await t.owner.ok("DELETE", `/workspaces/${t.workspace.id}`);
  await until(() => news.includes(`removed ${t.workspace.id}`));
  socket.close();
});

test("a socket doesn't outlive a session that ends while it connects", async (ctx) => {
  const p = await person(server);
  const same = new Client(server);
  same.cookie = p.cookie;
  const query = server.db.query;
  ctx.after(() => (server.db.query = query));
  // The sign-out lands right after the socket's first look at the session, before it can be found in a room.
  server.db.query = async (sql, params) => {
    const found = await query(sql, params);
    if (/FROM tickln.sessions s/.test(sql)) {
      server.db.query = query;
      await same.ok("POST", "/auth/logout");
    }
    return found;
  };
  const socket = await p.socket();
  await until(() => socket.disconnected, "the socket to close");
  socket.close();
});

test("a socket from another website is refused", async () => {
  const p = await person(server);
  const upgrade = (origin) => new Promise((resolve, reject) => {
    const headers = { Cookie: p.cookie, Origin: origin, Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" };
    get(`${server.url}/socket.io/?EIO=4&transport=websocket`, { headers })
      .on("upgrade", (res, socket) => (socket.destroy(), resolve(res.statusCode)))
      .on("response", (res) => (res.resume(), resolve(res.statusCode))).on("error", reject);
  });
  assert.equal(await upgrade("https://evil.example"), 400);
  assert.equal(await upgrade(ORIGIN), 101, "the same request from Tickln itself is taken, so it was the origin");
  // Long polling is off, for everybody.
  for (const Origin of ["https://evil.example", ORIGIN]) {
    const res = await fetch(`${server.url}/socket.io/?EIO=4&transport=polling`, { headers: { Cookie: p.cookie, Origin } });
    assert.ok([400, 403].includes(res.status), `${res.status}`);
  }
});
