import { Router } from "express";
import { invalid, Problem } from "../errors.js";
import { requireSession } from "../session.js";
import { countUnread, getUpdates } from "../updates.js";
import { bool, id, isId, parse, PRIORITIES } from "../validate.js";

const URGENT_FIRST = `ARRAY[${PRIORITIES.toReversed().map((p) => `'${p}'`).join(", ")}]`;
const pageSize = (value, usual) => (/^\d{1,3}$/.test(value ?? "") ? Math.min(100, Math.max(1, Number(value))) : usual);
const updateId = (value) => {
  if (typeof value !== "string" || !/^\d{1,18}$/.test(value)) throw new Problem("BAD_CURSOR");
  return value;
};

/** Where a page of "my tasks" ended: due date, priority and id of its last task. */
const toCursor = (r) => [r.due ?? "none", r.rank, r.id].join("_");
function readCursor(value) {
  if (value === undefined) return null;
  const [due, rank, taskId, ...rest] = String(value).split("_");
  const date = new Date(`${due}T00:00:00Z`);
  const isDay = /^\d{4}-\d\d-\d\d$/.test(due) && !Number.isNaN(+date) && date.toISOString().startsWith(due);
  if (rest.length || !(due === "none" || isDay) || !/^[1-5]$/.test(rank) || !isId(taskId)) throw invalid({ after: "BAD_CURSOR" });
  return [due === "none" ? "infinity" : due, Number(rank), taskId];
}

/** What belongs to one person across all their workspaces. */
export function personalRoutes({ db, command }) {
  const router = Router();
  router.use(["/me/tasks", "/updates"], requireSession);

  router.get("/me/tasks", async (req, res) => {
    const limit = pageSize(req.query.limit, 50);
    const after = readCursor(req.query.after);
    // No date sorts last. The client makes the groups, because only it knows what day it is for this person.
    const { rows } = await db.query(
      `SELECT t.id, t.number, t.title, t.priority, to_char(t.due_on, 'YYYY-MM-DD') AS due, k.rank, s.id AS workspace_id, s.name AS workspace_name,
         b.id AS board_id, b.name AS board_name, l.id AS list_id, l.name AS list_name
       FROM tickln.task_assignees a JOIN tickln.tasks t ON t.id = a.task_id AND NOT t.archived
         JOIN tickln.lists l ON l.id = t.list_id AND NOT l.archived AND NOT l.finished
         JOIN tickln.boards b ON b.id = t.board_id AND NOT b.archived
         JOIN tickln.workspaces s ON s.id = b.workspace_id AND (s.expires_at IS NULL OR s.expires_at > now())
         JOIN tickln.members m ON m.workspace_id = s.id AND m.user_id = a.user_id
         CROSS JOIN LATERAL (SELECT coalesce(t.due_on, 'infinity'::date) AS due, array_position(${URGENT_FIRST}, t.priority) AS rank) k
       WHERE a.user_id = $1 ${after ? "AND (k.due, k.rank, t.id) > ($3::date, $4::int, $5::uuid)" : ""}
       ORDER BY k.due, k.rank, t.id LIMIT $2`, [req.session.user.id, limit + 1, ...(after ?? [])]);
    res.json({
      tasks: rows.slice(0, limit).map((r) => ({
        id: r.id, number: r.number, title: r.title, priority: r.priority, dueOn: r.due,
        workspace: { id: r.workspace_id, name: r.workspace_name }, board: { id: r.board_id, name: r.board_name }, list: { id: r.list_id, name: r.list_name },
      })),
      next: rows.length > limit ? toCursor(rows[limit - 1]) : null,
    });
  });

  router.get("/updates", async (req, res) => {
    const { after } = parse({ after: req.query.after ?? null }, { after: (v) => (v === null ? null : updateId(v)) });
    res.json(await db.snapshot((q) => getUpdates(q, req.session.user.id, { limit: pageSize(req.query.limit, 30), after })));
  });

  router.post("/updates/read", command(async () => {}, async (w) => {
    const input = parse(w.body, {}, { taskId: id("The task"), all: bool("All"), upTo: updateId });
    if (!input.taskId && !input.all) throw invalid({ body: "NOTHING_CHOSEN" });
    await w.q(
      `UPDATE tickln.updates SET read_at = now()
       WHERE user_id = $1 AND read_at IS NULL AND ($2::uuid IS NULL OR task_id = $2::uuid) AND ($3::bigint IS NULL OR id <= $3::bigint)`,
      [w.user.id, input.taskId ?? null, input.upTo ?? null]);
    w.unread.add(w.user.id);
    return { unread: (await countUnread(w.q, [w.user.id])).get(w.user.id) ?? 0 };
  }));

  return router;
}
