import { createHash } from "node:crypto";
import { ApiError, invalid } from "./errors.js";
import { isId } from "./validate.js";

const RANK = { viewer: 0, member: 1, admin: 2, owner: 3 };
export const atLeast = (role, needed) => RANK[role] >= RANK[needed];

/** The caller's membership, or 404. A stranger can't tell a hidden workspace from a missing one. */
export async function membership(q, workspaceId, userId) {
  const { rows } = isId(workspaceId)
    ? await q(
        `SELECT w.id, w.name, w.expires_at, m.role FROM tickln.workspaces w JOIN tickln.members m ON m.workspace_id = w.id
         WHERE w.id = $1 AND m.user_id = $2 AND (w.expires_at IS NULL OR w.expires_at > now())`, [workspaceId, userId])
    : { rows: [] };
  if (!rows[0]) throw new ApiError("WORKSPACE_NOT_FOUND");
  return rows[0];
}

const BOARD_OF = {
  board: "SELECT id AS board_id FROM tickln.boards WHERE id = $1",
  list: "SELECT board_id FROM tickln.lists WHERE id = $1",
  task: "SELECT board_id FROM tickln.tasks WHERE id = $1",
  comment: "SELECT t.board_id FROM tickln.comments c JOIN tickln.tasks t ON t.id = c.task_id WHERE c.id = $1",
};

/** The board that holds a board, list, task or comment, with the caller's role on it. */
export async function boardAccess(q, kind, id, userId, { lock = false } = {}) {
  const missing = new ApiError(`${kind.toUpperCase()}_NOT_FOUND`);
  if (!isId(id)) throw missing;
  const found = (await q(BOARD_OF[kind], [id])).rows[0];
  if (!found) throw missing;
  // The lock comes first and the role is read after it, so a member removed meanwhile is already gone.
  const board = (await q(`SELECT * FROM tickln.boards WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [found.board_id])).rows[0];
  if (!board) throw missing;
  const member = await membership(q, board.workspace_id, userId).catch((err) => {
    throw err instanceof ApiError ? missing : err;
  });
  return { board, role: member.role };
}

/**
 * Wraps every change:
 *  - `open` checks the role and takes the lock,
 *  - `run` makes the change and returns the answer (nothing means 204),
 *  - the answer is stored under the client's mutation id in the same transaction,
 *  - live events go out only after the commit.
 */
export function commands({ db, live }) {
  return (open, run, { secret = false, remember = (answer) => answer, again = (w, answer) => answer } = {}) => async (req, res) => {
    const id = req.get("x-mutation-id")?.toLowerCase() ?? null;
    if (id !== null && !isId(id)) throw new ApiError("BAD_MUTATION_ID");
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([req.method, req.path, secret ? null : (req.body ?? null)])).digest("hex");

    const work = await db.tx(async (q) => {
      const w = { q, req, user: req.session.user, body: req.body, mutationId: id, firstSeq: new Map(), unread: new Set(), news: [] };
      const stored = async () => {
        const row = (await q("SELECT * FROM tickln.mutations WHERE user_id = $1 AND id = $2", [w.user.id, id])).rows[0];
        if (row && row.fingerprint !== fingerprint) throw new ApiError("MUTATION_REUSED");
        return row;
      };
      const before = id && (await stored());
      if (before?.status === 204) return { ...w, answer: undefined };
      await open(w);
      if (id) {
        const mine = await q(
          `INSERT INTO tickln.mutations (user_id, id, fingerprint) VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING RETURNING id`, [w.user.id, id, fingerprint]);
        if (!mine.rows.length) {
          const { body } = (await stored()) ?? {};
          return { ...w, answer: body ? await again(w, body) : undefined };
        }
      }
      w.answer = await run(w);
      if (id) {
        await q("UPDATE tickln.mutations SET status = $3, body = $4 WHERE user_id = $1 AND id = $2", [
          w.user.id, id, w.answer ? 200 : 204, w.answer ? JSON.stringify(remember(w.answer)) : null]);
      }
      await live.announce(q, messagesOf(w)); // other processes hear of it with the commit
      return w;
    });

    if (work.answer) res.json(work.answer);
    else res.status(204).end();
    // The change is saved. A problem while telling others must not turn into an error for this client.
    await live.deliver(messagesOf(work));
    work.after?.();
  };
}

/** Everything a change has to tell, as messages for deliver in live.js. */
export const messagesOf = ({ news = [], firstSeq, unread }) => [
  ...news, ...[...firstSeq].map(([id, seq]) => ({ type: "board", id, seq })), ...(unread?.size ? [{ type: "unread", userIds: [...unread] }] : [])];

/**
 * Holds the row of the person who asks, and stops if they deleted their account while this request was on its way.
 * People come last in the order of locks, after workspaces and boards.
 */
export async function lockMyself(w) {
  const { rows } = await w.q("SELECT 1 FROM tickln.users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", [w.user.id]);
  if (!rows.length) throw new ApiError("UNAUTHENTICATED");
}

/** Opens the workspace in `/workspaces/:id/...` for a change. */
export const inWorkspace = (needed) => async (w) => {
  const { id } = w.req.params;
  if (isId(id)) await w.q("SELECT 1 FROM tickln.workspaces WHERE id = $1 FOR UPDATE", [id]);
  w.workspace = await membership(w.q, id, w.user.id);
  w.role = w.workspace.role;
  if (!atLeast(w.role, needed)) throw new ApiError("ROLE_TOO_LOW");
};

/** Opens the board that holds the thing in the path. Changes to one board run one after the other. */
export const onBoard = (kind, { archivedToo = false } = {}) => async (w) => {
  Object.assign(w, await boardAccess(w.q, kind, w.req.params.id, w.user.id, { lock: true }));
  if (!atLeast(w.role, "member")) throw new ApiError("VIEWER_READ_ONLY");
  if (w.board.archived && !archivedToo) throw new ApiError("BOARD_ARCHIVED");
};

/** Adds the next numbered event to a board. The board row must be locked. */
export async function addEvent(w, boardId, type, payload) {
  const { seq } = (await w.q("UPDATE tickln.boards SET seq = seq + 1 WHERE id = $1 RETURNING seq", [boardId])).rows[0];
  const event = { seq, boardId, mutationId: w.mutationId, userId: w.user.id, type, ...payload };
  await w.q("INSERT INTO tickln.events (board_id, seq, payload) VALUES ($1, $2, $3)", [boardId, seq, JSON.stringify(event)]);
  if (!w.firstSeq.has(boardId)) w.firstSeq.set(boardId, seq);
}

export async function checkLimit(q, reason, table, column, id, max) {
  const { n } = (await q(`SELECT count(*)::int AS n FROM tickln.${table} WHERE ${column} = $1`, [id])).rows[0];
  if (n >= max) throw new ApiError(reason, { max });
}

/** Runs a statement and reports a duplicate name as a problem of that field. */
export async function uniqueName(promise) {
  try {
    return await promise;
  } catch (err) {
    if (err.code === "23505") throw invalid({ name: "NAME_TAKEN" });
    throw err;
  }
}
