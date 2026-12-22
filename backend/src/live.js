import { Server } from "socket.io";
import { ApiError } from "./errors.js";
import { findSession } from "./session.js";
import { countUnread } from "./updates.js";
import { boardAccess } from "./work.js";

const boardRoom = (id) => `board:${id}`;
const workspaceRoom = (id) => `workspace:${id}`;
const userRoom = (id) => `user:${id}`;
const sessionRoom = (hash) => `session:${hash}`;

/** Live events and presence. Sockets only listen: every change goes through the HTTP API. */
export function createLive({ httpServer, db, isAllowedOrigin }) {
  const io = new Server(httpServer, {
    maxHttpBufferSize: 10_000,
    serveClient: false,
    // Non-browser clients send no Origin; they still need the cookie.
    allowRequest: (req, done) => done(null, !req.headers.origin || isAllowedOrigin(req.headers.origin)),
  });
  const sent = new Map(); // board id -> last seq that went out
  const queue = new Map(); // board id -> the send that is running
  const toTell = new Set(); // people whose number of unread updates may have changed
  let telling = Promise.resolve();
  const q = (sql, params) => db.query(sql, params);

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
    socket.join([userRoom(userId), sessionRoom(hash)]);
    // The session may have ended between the sign-in above and joining its room, where nobody could reach this socket yet.
    const signedIn = findSession(db, socket.handshake.headers.cookie).then((session) => {
      if (!session) throw new ApiError("UNAUTHENTICATED");
    });

    socket.on("board:join", async (message, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const boardId = String(message?.boardId ?? "").toLowerCase();
      const room = boardRoom(boardId);
      try {
        await signedIn;
        await boardAccess(q, "board", boardId, userId);
        if (!socket.connected) return;
        await socket.join(room);
        // Look again now that the socket is in the room: access may have ended in between, and this seq misses nothing.
        const { board } = await boardAccess(q, "board", boardId, userId);
        if (!sent.has(boardId)) sent.set(boardId, board.seq);
        reply({ ok: true, seq: board.seq });
        presence(boardId);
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
      presence(boardId);
    });

    let boards = [];
    socket.on("disconnecting", () => (boards = [...socket.rooms].filter((r) => r.startsWith("board:")).map((r) => r.slice(6))));
    socket.on("disconnect", () => boards.forEach(presence));

    signedIn.then(() => joinWorkspaces(socket)).catch((err) => {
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

  function presence(boardId) {
    const ids = io.of("/").adapter.rooms.get(boardRoom(boardId)) ?? [];
    const users = [...ids].map((id) => io.of("/").sockets.get(id)?.data.userId).filter(Boolean);
    io.to(boardRoom(boardId)).emit("presence", { boardId, userIds: [...new Set(users)].sort() });
  }

  async function send(boardId, firstSeq) {
    if (!io.of("/").adapter.rooms.has(boardRoom(boardId))) return;
    const from = sent.get(boardId) ?? firstSeq - 1;
    const { rows } = await q("SELECT seq, payload FROM tickln.events WHERE board_id = $1 AND seq > $2 ORDER BY seq", [boardId, from]);
    for (const { seq, payload } of rows) {
      io.to(boardRoom(boardId)).emit("event", payload);
      sent.set(boardId, seq);
    }
  }

  /** Sends each person's number to all their screens. One after the other, so that the last number sent is the newest. */
  function tellUnread(userIds) {
    for (const id of userIds) if (io.of("/").adapter.rooms.has(userRoom(id))) toTell.add(id);
    if (!toTell.size) return telling.catch(() => {});
    return (telling = telling.catch(() => {}).then(async () => {
      const ids = [...toTell];
      toTell.clear();
      if (!ids.length) return;
      const unread = await countUnread(q, ids);
      for (const id of ids) io.to(userRoom(id)).emit("updates", { unread: unread.get(id) ?? 0 });
    }));
  }

  return {
    io,
    tellUnread,
    /** Sends what was saved since the last send, in order. Reading it back keeps two quick changes from swapping. */
    publish(boardId, firstSeq) {
      const run = (queue.get(boardId) ?? Promise.resolve()).catch(() => {}).then(() => send(boardId, firstSeq));
      queue.set(boardId, run);
      return run.finally(() => queue.get(boardId) === run && queue.delete(boardId));
    },
    workspaceChanged: (workspaceId) => io.to(workspaceRoom(workspaceId)).emit("workspace", { workspaceId }),
    memberAdded: (workspaceId, userId) => io.in(userRoom(userId)).socketsJoin(workspaceRoom(workspaceId)),
    memberRemoved(workspaceId, userId, boardIds) {
      io.in(userRoom(userId)).socketsLeave([workspaceRoom(workspaceId), ...boardIds.map(boardRoom)]);
      io.to(userRoom(userId)).emit("removed", { workspaceId });
      boardIds.forEach(presence);
    },
    workspaceDeleted(workspaceId, boardIds) {
      const people = [...(io.of("/").adapter.rooms.get(workspaceRoom(workspaceId)) ?? [])].map((id) => io.of("/").sockets.get(id)?.data.userId).filter(Boolean);
      io.to(workspaceRoom(workspaceId)).emit("removed", { workspaceId });
      io.in(workspaceRoom(workspaceId)).socketsLeave(boardIds.map(boardRoom));
      io.in(workspaceRoom(workspaceId)).socketsLeave(workspaceRoom(workspaceId));
      return tellUnread(people);
    },
    endSessions: (hashes) => hashes.length && io.in(hashes.map(sessionRoom)).disconnectSockets(true),
    endExpired() {
      for (const socket of io.of("/").sockets.values()) if (socket.data.expiresAt <= Date.now()) socket.disconnect(true);
    },
    close: () => io.close(), // closes the HTTP server too
  };
}
