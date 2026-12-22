import { randomUUID } from "node:crypto";
import { Server } from "socket.io";
import { announce, listen } from "./bus.js";
import { ApiError } from "./errors.js";
import { log } from "./log.js";
import { findSession } from "./session.js";
import { countUnread } from "./updates.js";
import { boardAccess } from "./work.js";

const boardRoom = (id) => `board:${id}`;
const workspaceRoom = (id) => `workspace:${id}`;
const userRoom = (id) => `user:${id}`;
const sessionRoom = (hash) => `session:${hash}`;
const idsIn = (rooms, kind) => [...rooms].filter((r) => r.startsWith(`${kind}:`)).map((r) => r.slice(kind.length + 1));

/** Runs `job(key)` one after the other for each key. Calls that come while one is waiting are served by that one. */
function inTurn(job) {
  const turns = new Map();
  const start = (key) => {
    const turn = { next: null };
    turns.set(key, turn);
    turn.now = job(key).catch((err) => log.error("Presence failed", err)).then(() => {
      if (!turn.next) turns.delete(key); // returns nothing: a returned promise would be waited for, and the next turn waits for this one
    });
    return turn.now;
  };
  return (key) => {
    const turn = turns.get(key);
    return turn ? (turn.next ??= turn.now.then(() => start(key))) : start(key);
  };
}

/**
 * Live events and presence. Sockets only listen: every change goes through the HTTP API.
 * Each process serves its own sockets. What happens is told as messages (see `deliver`), which reach the other processes over the bus.
 */
export function createLive({ httpServer, db, isAllowedOrigin, heartbeatMs = 10_000 }) {
  const io = new Server(httpServer, {
    maxHttpBufferSize: 10_000,
    serveClient: false,
    // WebSocket only. Long polling would need every request of a browser to reach the same process.
    transports: ["websocket"],
    // Non-browser clients send no Origin; they still need the cookie.
    allowRequest: (req, done) => done(null, !req.headers.origin || isAllowedOrigin(req.headers.origin)),
  });
  const me = randomUUID(); // this process
  const { rooms } = io.of("/").adapter;
  const { sockets } = io.of("/");
  const sent = new Map(); // board id -> last seq that went out
  const queue = new Map(); // board id -> the send that is running
  const written = new Map(); // board id -> the people of this process that the database knows of, as JSON
  const others = new Map(); // board id -> the people last seen on it in other processes
  const toTell = new Set(); // people whose number of unread updates may have changed
  const owed = new Map(); // what failed, by name -> the work to do again
  let telling = Promise.resolve();
  let repairing = null, pause = 0;
  let breaks = 0; // how often messages of other processes may have been missed
  let beating, closing = false;
  const q = (sql, params) => db.query(sql, params);
  const bus = db.kind === "postgres"
    ? listen({ db, from: me, pingMs: heartbeatMs, onMessage: (m) => deliver([m]), onBack })
    : null;

  function onBack() {
    breaks += 1;
    return surely("catching up", catchUp);
  }

  /**
   * Does live work that needs the database. What fails is done again until it works, because nothing else would ask for it:
   * a board that missed something looks connected and stays behind. Never throws.
   */
  async function surely(name, job) {
    try {
      await job();
    } catch (err) {
      owe(name, job, err);
    }
  }

  function owe(name, job, err) {
    log.error(`Live updates: ${name} failed, trying again`, err);
    if (!owed.has(name)) owed.set(name, job); // the first one asked for the most
    repairSoon();
  }

  function repairSoon() {
    if (repairing || closing) return;
    pause = Math.min(5000, pause * 2 || 250);
    repairing = setTimeout(async () => {
      const jobs = [...owed];
      owed.clear();
      await Promise.all(jobs.map(([name, job]) => surely(name, job))); // none of them starts another timer while this one is set
      repairing = null;
      if (owed.size) repairSoon();
      else pause = 0;
    }, pause);
  }

  io.use(async (socket, next) => {
    try {
      const session = await findSession(db, socket.handshake.headers.cookie);
      if (!session) return next(new Error("UNAUTHENTICATED"));
      socket.data = { userId: session.user.id, hash: session.hash, expiresAt: +session.expiresAt };
      next();
    } catch (err) {
      log.error("Socket sign-in failed", err);
      next(new Error("UNAVAILABLE"));
    }
  });

  io.on("connection", (socket) => {
    const { userId, hash } = socket.data;
    const breaksBefore = breaks;
    socket.join([userRoom(userId), sessionRoom(hash)]);
    // The session may have ended between the sign-in above and joining its room, where nobody could reach this socket yet.
    const signedIn = findSession(db, socket.handshake.headers.cookie).then((session) => {
      if (!session) throw new ApiError("UNAUTHENTICATED");
    });

    socket.on("board:join", async (message, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const boardId = String(message?.boardId ?? "").toLowerCase();
      const room = boardRoom(boardId);
      const before = breaks;
      try {
        await signedIn;
        await boardAccess(q, "board", boardId, userId);
        if (!socket.connected) return;
        await socket.join(room);
        // Look again now that the socket is in the room: access may have ended in between, and this seq misses nothing.
        const { board } = await boardAccess(q, "board", boardId, userId);
        if (!sent.has(boardId)) sent.set(boardId, board.seq);
        reply({ ok: true, seq: board.seq });
        showPresence(boardId);
        if (breaks !== before) await surely("catching up", catchUp); // it ran before this board was known
      } catch (err) {
        socket.leave(room);
        if (!(err instanceof ApiError)) log.error("Joining a board failed", err);
        reply({ ok: false, code: err instanceof ApiError ? err.code : "UNAVAILABLE" });
      }
    });

    socket.on("board:leave", (message) => {
      const boardId = String(message?.boardId ?? "").toLowerCase();
      if (!socket.rooms.has(boardRoom(boardId))) return;
      socket.leave(boardRoom(boardId));
      showPresence(boardId);
    });

    let boards = [];
    socket.on("disconnecting", () => (boards = idsIn(socket.rooms, "board")));
    socket.on("disconnect", () => boards.forEach(showPresence));

    signedIn.then(() => joinWorkspaces(socket)).then(() => breaks !== breaksBefore && surely("catching up", catchUp)).catch((err) => {
      if (!(err instanceof ApiError)) log.error("Joining workspaces failed", err);
      socket.disconnect(true); // the client reconnects and tries again
    });
  });

  io.of("/").adapter.on("delete-room", (room) => {
    if (!room.startsWith("board:")) return;
    sent.delete(room.slice(6));
    others.delete(room.slice(6));
  });

  async function joinWorkspaces(socket) {
    const read = async () =>
      (await q("SELECT workspace_id AS id FROM tickln.members WHERE user_id = $1", [socket.data.userId])).rows.map((r) => workspaceRoom(r.id));
    const first = await read();
    if (!socket.connected) return;
    socket.join(first);
    const now = new Set(await read()); // a removal may have happened while joining
    first.filter((room) => !now.has(room)).forEach((room) => socket.leave(room));
  }

  const socketsOn = (boardId) => [...(rooms.get(boardRoom(boardId)) ?? [])].map((id) => sockets.get(id)).filter(Boolean);
  const peopleHere = (boardId) => [...new Set(socketsOn(boardId).map((s) => s.data.userId))].sort();

  /**
   * Takes everybody off a board who may not see it any more. The message about that comes from the process where it happened, and
   * may be lost: while LISTEN is away, or on a dead connection that nobody has noticed yet. So it is looked up before anything is sent.
   */
  async function clearRoom(boardId) {
    if (!bus) return; // one process tells itself
    const here = socketsOn(boardId);
    if (!here.length) return;
    const { rows } = await q(
      `SELECT s.token_hash FROM tickln.boards b JOIN tickln.members m ON m.workspace_id = b.workspace_id
         JOIN tickln.sessions s ON s.user_id = m.user_id AND s.expires_at > now()
       WHERE b.id = $1 AND s.token_hash IN (SELECT jsonb_array_elements_text($2::jsonb))`, [boardId, JSON.stringify([...new Set(here.map((s) => s.data.hash))])]);
    const may = new Set(rows.map((r) => r.token_hash));
    for (const socket of here) if (!may.has(socket.data.hash)) socket.leave(boardRoom(boardId));
  }

  /** Tells the database who looks at a board here, if that has changed, and shows everybody here who looks at it anywhere. */
  const showPresence = inTurn(async (boardId) => {
    if (closing) return;
    if (bus) {
      try {
        await clearRoom(boardId);
        const here = peopleHere(boardId);
        const now = JSON.stringify(here);
        if (now !== (written.get(boardId) ?? "[]")) {
          await db.tx(async (tx) => {
            if (here.length) {
              await tx(`INSERT INTO tickln.presence (process_id, board_id, user_ids) VALUES ($1, $2, $3)
                ON CONFLICT (process_id, board_id) DO UPDATE SET user_ids = excluded.user_ids`, [me, boardId, now]);
            } else await tx("DELETE FROM tickln.presence WHERE process_id = $1 AND board_id = $2", [me, boardId]);
            await announce(db, tx, me, [{ type: "presence", id: boardId }]);
          });
          if (here.length) written.set(boardId, now);
          else written.delete(boardId);
        }
        if (here.length) {
          // A row counts until it is cleared away. A process that is only late still has its people.
          const { rows } = await q("SELECT p.user_ids FROM tickln.presence p WHERE p.board_id = $1 AND p.process_id <> $2", [boardId, me]);
          if (rooms.has(boardRoom(boardId))) others.set(boardId, rows.flatMap((r) => r.user_ids));
        }
      } catch (err) {
        owe(`presence on ${boardId}`, () => showPresence(boardId), err); // until then the people last known are shown
      }
    }
    if (rooms.has(boardRoom(boardId))) {
      io.to(boardRoom(boardId)).emit("presence", { boardId, userIds: [...new Set([...peopleHere(boardId), ...(others.get(boardId) ?? [])])].sort() });
    }
  });

  /** Says that this process is alive, clears away those that aren't, and repeats what couldn't be written. */
  async function heartbeat() {
    const { rows } = await q("UPDATE tickln.processes SET seen_at = now() WHERE id = $1 RETURNING id", [me]);
    // Not there: the others took this process for dead, for example after the computer slept.
    if (!rows.length) await q("INSERT INTO tickln.processes (id) VALUES ($1) ON CONFLICT DO NOTHING", [me]);
    const boards = await db.tx(async (tx) => {
      // Who is dead is decided once, here. A process that renews its row at the same moment is waited for, and stays with all its people.
      await tx("DELETE FROM tickln.processes WHERE seen_at < now() - $1::int * interval '1 millisecond'", [3 * heartbeatMs]);
      const gone = await tx("DELETE FROM tickln.presence p WHERE NOT EXISTS (SELECT 1 FROM tickln.processes s WHERE s.id = p.process_id) RETURNING board_id");
      const ids = [...new Set(gone.rows.map((r) => r.board_id))];
      await announce(db, tx, me, ids.map((id) => ({ type: "presence", id })));
      return ids;
    });
    // What this process wrote may have been cleared away by others, so the database says what is there, not `written`.
    const { rows: mine } = await q("SELECT board_id, user_ids FROM tickln.presence WHERE process_id = $1", [me]);
    const there = new Map(mine.map((r) => [r.board_id, JSON.stringify(r.user_ids)]));
    const behind = [...new Set([...there.keys(), ...written.keys(), ...idsIn(rooms.keys(), "board")])].filter((id) => JSON.stringify(peopleHere(id)) !== (there.get(id) ?? "[]"));
    for (const id of behind) written.set(id, "unknown"); // so that it is written again
    await Promise.all([...new Set([...boards, ...behind])].map(showPresence));
  }

  async function send(boardId, firstSeq) {
    if (!rooms.has(boardRoom(boardId))) return;
    const from = sent.get(boardId) ?? firstSeq - 1;
    if (from < 0) return; // everybody who was here has gone. Whoever has come since reads the board as it is now
    const { rows } = await q("SELECT seq, payload FROM tickln.events WHERE board_id = $1 AND seq > $2 ORDER BY seq", [boardId, from]);
    if (!rows.length) return;
    await clearRoom(boardId); // after reading: whoever was removed before one of these events is out by now
    if (!rooms.has(boardRoom(boardId))) return;
    for (const { seq, payload } of rows) {
      io.to(boardRoom(boardId)).emit("event", payload);
      sent.set(boardId, seq);
    }
  }

  /** Sends what was saved since the last send, in order. Reading it back keeps two quick changes from swapping. */
  function publish(boardId, firstSeq) {
    const run = (queue.get(boardId) ?? Promise.resolve()).catch(() => {}).then(() => send(boardId, firstSeq));
    queue.set(boardId, run);
    return run.finally(() => queue.get(boardId) === run && queue.delete(boardId));
  }

  /** Sends each person's number to all their screens. One after the other, so that the last number sent is the newest. */
  function tellUnread(userIds) {
    for (const id of userIds) if (rooms.has(userRoom(id))) toTell.add(id);
    if (!toTell.size) return telling.catch(() => {});
    return (telling = telling.catch(() => {}).then(async () => {
      const ids = [...toTell];
      toTell.clear();
      if (!ids.length) return;
      const unread = await countUnread(q, ids).catch((err) => {
        ids.forEach((id) => toTell.add(id));
        throw err;
      });
      for (const id of ids) io.to(userRoom(id)).emit("updates", { unread: unread.get(id) ?? 0 });
    }));
  }

  /** What each message does to the sockets of this process. */
  const on = {
    board: ({ id, seq }) => surely(`events of ${id}`, () => publish(id, seq)),
    presence: ({ id }) => rooms.has(boardRoom(id)) && showPresence(id),
    unread: ({ userIds }) => surely("the number of updates", () => tellUnread(userIds)),
    workspace: ({ id }) => io.to(workspaceRoom(id)).emit("workspace", { workspaceId: id }),
    joined: ({ workspaceId, userId }) => io.in(userRoom(userId)).socketsJoin(workspaceRoom(workspaceId)),
    left({ workspaceId, userId, boardIds }) {
      io.in(userRoom(userId)).socketsLeave([workspaceRoom(workspaceId), ...boardIds.map(boardRoom)]);
      io.to(userRoom(userId)).emit("removed", { workspaceId });
      boardIds.forEach(showPresence);
    },
    deleted({ workspaceId, boardIds }) {
      const people = [...(rooms.get(workspaceRoom(workspaceId)) ?? [])].map((id) => sockets.get(id)?.data.userId).filter(Boolean);
      io.to(workspaceRoom(workspaceId)).emit("removed", { workspaceId });
      io.in(workspaceRoom(workspaceId)).socketsLeave(boardIds.map(boardRoom));
      io.in(workspaceRoom(workspaceId)).socketsLeave(workspaceRoom(workspaceId));
      return on.unread({ userIds: people });
    },
    sessions: ({ hashes }) => hashes.length && io.in(hashes.map(sessionRoom)).disconnectSockets(true),
  };

  /** Does here what the messages say. The change is saved already, so a problem is only logged. */
  async function deliver(messages) {
    for (const message of messages) {
      try {
        await on[message.type]?.(message);
      } catch (err) {
        log.error("Live update failed", err);
      }
    }
  }

  /** Messages of other processes were missed. The database knows what is true now, so everything here is compared with it. */
  async function catchUp() {
    // Only what the sockets are in now is compared. Whatever they join from here on was checked after the break.
    const seen = new Map([...sockets.values()].map((s) => [s, { boards: idsIn(s.rooms, "board"), workspaces: idsIn(s.rooms, "workspace") }]));
    const all = [...seen.keys()];
    if (closing || !all.length) return;
    const list = (values) => [JSON.stringify([...new Set(values)])];
    const boardIds = idsIn(rooms.keys(), "board");
    const [sessions, members, boards] = await Promise.all([
      q("SELECT token_hash FROM tickln.sessions WHERE expires_at > now() AND token_hash IN (SELECT jsonb_array_elements_text($1::jsonb))", list(all.map((s) => s.data.hash))),
      q("SELECT user_id, workspace_id FROM tickln.members WHERE user_id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)", list(all.map((s) => s.data.userId))),
      q("SELECT id, workspace_id FROM tickln.boards WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)", list(boardIds)),
    ]);
    const valid = new Set(sessions.rows.map((r) => r.token_hash));
    const workspaceOf = new Map(boards.rows.map((r) => [r.id, r.workspace_id]));
    const mine = Map.groupBy(members.rows, (r) => r.user_id);
    const changed = [];
    for (const [socket, was] of seen) {
      if (!valid.has(socket.data.hash)) {
        socket.disconnect(true);
        continue;
      }
      const now = new Set((mine.get(socket.data.userId) ?? []).map((r) => r.workspace_id));
      const gone = was.workspaces.filter((id) => !now.has(id));
      for (const id of gone) {
        socket.leave(workspaceRoom(id));
        socket.emit("removed", { workspaceId: id });
      }
      was.boards.filter((id) => !now.has(workspaceOf.get(id))).forEach((id) => socket.leave(boardRoom(id)));
      if (gone.length || now.size > was.workspaces.length) changed.push(socket);
    }
    await Promise.all(changed.map(joinWorkspaces)); // reads again, because the answer above may be old by now
    for (const id of idsIn(rooms.keys(), "workspace")) on.workspace({ id });
    await Promise.all([
      ...boardIds.map((id) => on.board({ id, seq: 0 })),
      ...boardIds.map(showPresence),
      on.unread({ userIds: all.map((s) => s.data.userId) }),
    ]);
  }

  return {
    io,
    deliver,
    /** Hands the messages to the other processes when the transaction of `tx` commits. */
    announce: (tx, messages) => announce(db, tx, me, messages),
    /** For a change that has no transaction of its own: tells the others and does it here. */
    async tell(messages) {
      await surely(`telling the others (${randomUUID()})`, () => announce(db, q, me, messages));
      await deliver(messages);
    },
    isUp: () => !bus || bus.isUp(),
    endExpired() {
      for (const socket of sockets.values()) if (socket.data.expiresAt <= Date.now()) socket.disconnect(true);
    },
    async start() {
      if (!bus) return;
      await bus.start();
      await heartbeat();
      beating = setInterval(() => heartbeat().catch((err) => log.error("Heartbeat failed, trying again", err)), heartbeatMs);
    },
    /** Closes the HTTP server too, and takes this process off the boards. */
    async close() {
      closing = true;
      clearInterval(beating);
      clearTimeout(repairing);
      await bus?.close();
      await io.close();
      if (!bus) return;
      await db.tx(async (tx) => {
        const { rows } = await tx("DELETE FROM tickln.presence WHERE process_id = $1 RETURNING board_id", [me]);
        await tx("DELETE FROM tickln.processes WHERE id = $1", [me]);
        await announce(db, tx, me, rows.map((r) => ({ type: "presence", id: r.board_id })));
      }).catch((err) => log.error("This process stays listed until its heartbeat runs out", err));
    },
  };
}