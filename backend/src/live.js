import { randomUUID } from "node:crypto";
import { Server } from "socket.io";
import { announce, listen } from "./bus.js";
import { ApiError } from "./errors.js";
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
    turn.now = job(key).catch((err) => console.error("Presence failed:", err)).then(() => {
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
  const toTell = new Set(); // people whose number of unread updates may have changed
  let telling = Promise.resolve();
  let breaks = 0; // how often messages of other processes may have been missed
  let beating, closing = false;
  const q = (sql, params) => db.query(sql, params);
  const bus = db.kind === "postgres"
    ? listen({ db, from: me, pingMs: heartbeatMs, onMessage: (m) => deliver([m]), onBack })
    : null;

  function onBack() {
    breaks += 1;
    catchUp().catch((err) => console.error("Catching up failed:", err));
  }

  io.use(async (socket, next) => {
    try {
      const session = await findSession(db, socket.handshake.headers.cookie);
      if (!session) return next(new Error("UNAUTHENTICATED"));
      socket.data = { userId: session.user.id, hash: session.hash, expiresAt: +session.expiresAt };
      next();
    } catch (err) {
      console.error("Socket sign-in failed:", err);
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
        if (breaks !== before) await catchUp(); // it ran before this board was known
      } catch (err) {
        socket.leave(room);
        if (!(err instanceof ApiError)) console.error("Joining a board failed:", err);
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

    signedIn.then(() => joinWorkspaces(socket)).then(() => breaks !== breaksBefore && catchUp()).catch((err) => {
      if (!(err instanceof ApiError)) console.error("Joining workspaces failed:", err);
      socket.disconnect(true); // the client reconnects and tries again
    });
  });

  io.of("/").adapter.on("delete-room", (room) => {
    if (room.startsWith("board:")) sent.delete(room.slice(6));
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

  const peopleHere = (boardId) =>
    [...new Set([...(rooms.get(boardRoom(boardId)) ?? [])].map((id) => sockets.get(id)?.data.userId).filter(Boolean))].sort();

  /** Tells the database who looks at a board here, if that has changed, and shows everybody here who looks at it anywhere. */
  const showPresence = inTurn(async (boardId) => {
    if (closing) return;
    const here = peopleHere(boardId);
    let elsewhere = [];
    if (bus) {
      try {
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
          const { rows } = await q(
            `SELECT p.user_ids FROM tickln.presence p JOIN tickln.processes s ON s.id = p.process_id AND s.seen_at > now() - $3::int * interval '1 millisecond'
             WHERE p.board_id = $1 AND p.process_id <> $2`, [boardId, me, 3 * heartbeatMs]);
          elsewhere = rows.flatMap((r) => r.user_ids);
        }
      } catch (err) {
        console.error("Presence of other processes is unknown for now:", err.message); // the next heartbeat tries again
      }
    }
    if (rooms.has(boardRoom(boardId))) {
      io.to(boardRoom(boardId)).emit("presence", { boardId, userIds: [...new Set([...peopleHere(boardId), ...elsewhere])].sort() });
    }
  });

  /** Says that this process is alive, clears away those that aren't, and repeats what couldn't be written. */
  async function heartbeat() {
    const { rows } = await q("UPDATE tickln.processes SET seen_at = now() WHERE id = $1 RETURNING id", [me]);
    if (!rows.length) {
      await q("INSERT INTO tickln.processes (id) VALUES ($1) ON CONFLICT DO NOTHING", [me]);
      written.clear(); // the others took this process for dead, for example after the computer slept
    }
    const boards = await db.tx(async (tx) => {
      const alive = "seen_at >= now() - $1::int * interval '1 millisecond'";
      const gone = await tx(
        `DELETE FROM tickln.presence p WHERE NOT EXISTS (SELECT 1 FROM tickln.processes s WHERE s.id = p.process_id AND s.${alive}) RETURNING board_id`, [3 * heartbeatMs]);
      await tx(`DELETE FROM tickln.processes WHERE NOT (${alive})`, [3 * heartbeatMs]);
      const ids = [...new Set(gone.rows.map((r) => r.board_id))];
      await announce(db, tx, me, ids.map((id) => ({ type: "presence", id })));
      return ids;
    });
    const behind = [...new Set([...written.keys(), ...idsIn(rooms.keys(), "board")])].filter((id) => JSON.stringify(peopleHere(id)) !== (written.get(id) ?? "[]"));
    await Promise.all([...new Set([...boards, ...behind])].map(showPresence));
  }

  async function send(boardId, firstSeq) {
    if (!rooms.has(boardRoom(boardId))) return;
    const from = sent.get(boardId) ?? firstSeq - 1;
    const { rows } = await q("SELECT seq, payload FROM tickln.events WHERE board_id = $1 AND seq > $2 ORDER BY seq", [boardId, from]);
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
      const unread = await countUnread(q, ids);
      for (const id of ids) io.to(userRoom(id)).emit("updates", { unread: unread.get(id) ?? 0 });
    }));
  }

  /** What each message does to the sockets of this process. */
  const on = {
    board: ({ id, seq }) => publish(id, seq),
    presence: ({ id }) => rooms.has(boardRoom(id)) && showPresence(id),
    unread: ({ userIds }) => tellUnread(userIds),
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
      return tellUnread(people);
    },
    sessions: ({ hashes }) => hashes.length && io.in(hashes.map(sessionRoom)).disconnectSockets(true),
  };

  /** Does here what the messages say. The change is saved already, so a problem is logged and clients catch up. */
  async function deliver(messages) {
    for (const message of messages) {
      try {
        await on[message.type]?.(message);
      } catch (err) {
        console.error("Live update failed, clients will catch up:", err);
      }
    }
  }

  /** Messages of other processes were missed. The database knows what is true now, so everything here is compared with it. */
  async function catchUp() {
    const all = [...sockets.values()];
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
    for (const socket of all) {
      if (!valid.has(socket.data.hash)) {
        socket.disconnect(true);
        continue;
      }
      const now = new Set((mine.get(socket.data.userId) ?? []).map((r) => r.workspace_id));
      for (const id of idsIn(socket.rooms, "workspace").filter((id) => !now.has(id))) {
        socket.leave(workspaceRoom(id));
        socket.emit("removed", { workspaceId: id });
      }
      idsIn(socket.rooms, "board").filter((id) => !now.has(workspaceOf.get(id))).forEach((id) => socket.leave(boardRoom(id)));
      socket.join([...now].map(workspaceRoom));
    }
    for (const id of idsIn(rooms.keys(), "workspace")) on.workspace({ id });
    await Promise.all([
      ...boardIds.filter((id) => sent.has(id)).map((id) => publish(id, 0)),
      ...boardIds.map(showPresence),
      tellUnread(all.map((s) => s.data.userId)),
    ]);
  }

  return {
    io,
    deliver,
    /** Hands the messages to the other processes when the transaction of `tx` commits. */
    announce: (tx, messages) => announce(db, tx, me, messages),
    /** For a change that has no transaction of its own: tells the others and does it here. */
    async tell(messages) {
      await announce(db, q, me, messages).catch((err) => console.error("Other processes weren't told:", err.message));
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
      beating = setInterval(() => heartbeat().catch((err) => console.error("Heartbeat failed, trying again:", err.message)), heartbeatMs);
    },
    /** Closes the HTTP server too, and takes this process off the boards. */
    async close() {
      closing = true;
      clearInterval(beating);
      await bus?.close();
      await io.close();
      if (!bus) return;
      await db.tx(async (tx) => {
        const { rows } = await tx("DELETE FROM tickln.presence WHERE process_id = $1 RETURNING board_id", [me]);
        await tx("DELETE FROM tickln.processes WHERE id = $1", [me]);
        await announce(db, tx, me, rows.map((r) => ({ type: "presence", id: r.board_id })));
      }).catch((err) => console.error("This process stays listed until its heartbeat runs out:", err.message));
    },
  };
}