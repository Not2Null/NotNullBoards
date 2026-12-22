import { Router } from "express";
import { generateKeyBetween } from "fractional-indexing";
import { getTask, getTasks, toActivity, toBoard, toComment, toList } from "../board-data.js";
import { ApiError, forbidden, invalid } from "../errors.js";
import { requireSession } from "../session.js";
import { bool, checklist, day, id, ids, nullable, oneOf, parse, PRIORITIES, text } from "../validate.js";
import { addEvent, atLeast, boardAccess, checkLimit, onBoard } from "../work.js";

const MAX_REPLAY = 500;
const boardName = text("Name", 80);
const TASK_FIELDS = {
  title: text("Title", 255),
  description: text("Description", 10_000, { min: 0, trim: false }),
  priority: oneOf("Priority", PRIORITIES),
  dueOn: nullable(day),
  assigneeIds: ids("Assignees", 50),
  labelIds: ids("Labels", 50),
  checklist,
  archived: bool("Archived"),
};
const COLUMN = { title: "title", description: "description", priority: "priority", dueOn: "due_on", checklist: "checklist", archived: "archived" };

export function boardRoutes({ db, command }) {
  const router = Router();
  router.use(["/boards", "/lists", "/tasks", "/comments"], requireSession);

  router.get("/boards/:id", async (req, res) => {
    const since = /^\d{1,9}$/.test(req.query.since ?? "") ? Number(req.query.since) : null;
    res.json(await db.snapshot(async (q) => {
      const { board } = await boardAccess(q, "board", req.params.id, req.session.user.id);
      if (since !== null && since <= board.seq && board.seq - since <= MAX_REPLAY) {
        const { rows } = await q("SELECT payload FROM tickln.events WHERE board_id = $1 AND seq > $2 ORDER BY seq", [board.id, since]);
        // Old events are deleted after a while. With a hole in them the whole board is the right answer.
        if (rows.length === board.seq - since) return { seq: board.seq, events: rows.map((r) => r.payload) };
      }
      const lists = await q("SELECT * FROM tickln.lists WHERE board_id = $1 AND NOT archived ORDER BY position", [board.id]);
      const tasks = await getTasks(q,
        "t.board_id = $1 AND NOT t.archived AND t.list_id IN (SELECT l.id FROM tickln.lists l WHERE l.board_id = $1 AND NOT l.archived)", [board.id]);
      return { seq: board.seq, board: toBoard(board), lists: lists.rows.map(toList), tasks };
    }));
  });

  router.get("/boards/:id/archive", async (req, res) => {
    res.json(await db.snapshot(async (q) => {
      const { board } = await boardAccess(q, "board", req.params.id, req.session.user.id);
      const lists = await q("SELECT * FROM tickln.lists WHERE board_id = $1 AND archived ORDER BY position", [board.id]);
      return { lists: lists.rows.map(toList), tasks: await getTasks(q, "t.board_id = $1 AND t.archived", [board.id]) };
    }));
  });

  router.patch("/boards/:id", command(onBoard("board", { archivedToo: true }), async (w) => {
    const input = parse(w.body, {}, { name: boardName, archived: bool("Archived") });
    if (w.board.archived && input.archived !== false) throw new ApiError(409, "BOARD_ARCHIVED", "This board is archived. Restore it to make changes.");
    const next = { ...w.board, ...input };
    if (next.name !== w.board.name || next.archived !== w.board.archived) {
      await w.q("UPDATE tickln.boards SET name = $2, archived = $3 WHERE id = $1", [next.id, next.name, next.archived]);
      await addEvent(w, next.id, "board", { board: toBoard(next) });
      w.after.push((live) => live.workspaceChanged(next.workspace_id));
    }
    return { board: toBoard(next) };
  }));

  router.post("/boards/:id/lists", command(onBoard("board"), async (w) => {
    const input = parse(w.body, { name: boardName });
    await checkLimit(w.q, "lists", "board_id", w.board.id, 100, "lists on a board, archived ones included");
    const position = await place(w.q, "lists", "board_id", w.board.id, { atEnd: true });
    const list = toList((await w.q("INSERT INTO tickln.lists (board_id, name, position) VALUES ($1, $2, $3) RETURNING *", [
      w.board.id, input.name, position])).rows[0]);
    await addEvent(w, w.board.id, "list", { list });
    return { list };
  }));

  router.patch("/lists/:id", command(onBoard("list"), async (w) => {
    const input = parse(w.body, {}, { name: boardName, afterId: nullable(id("The list before")), archived: bool("Archived") });
    const old = (await w.q("SELECT * FROM tickln.lists WHERE id = $1", [w.req.params.id])).rows[0];
    const next = { ...old, name: input.name ?? old.name, archived: input.archived ?? old.archived };
    if (input.afterId !== undefined) {
      if (input.afterId === old.id) throw invalid({ afterId: "A list can't come after itself." });
      if (input.afterId) {
        const { rows } = await w.q("SELECT 1 FROM tickln.lists WHERE id = $1 AND board_id = $2", [input.afterId, w.board.id]);
        if (!rows.length) throw invalid({ afterId: "This list isn't on the board." });
      }
      next.position = (await place(w.q, "lists", "board_id", w.board.id, { afterId: input.afterId, moving: old })) ?? old.position;
    }
    if (next.name !== old.name || next.archived !== old.archived || next.position !== old.position) {
      await w.q("UPDATE tickln.lists SET name = $2, archived = $3, position = $4 WHERE id = $1", [next.id, next.name, next.archived, next.position]);
      await addEvent(w, w.board.id, "list", { list: toList(next) });
      if (old.archived && !next.archived) {
        // Screens that never had this list need its tasks as well.
        for (const task of await getTasks(w.q, "t.list_id = $1 AND NOT t.archived", [next.id])) await addEvent(w, w.board.id, "task", { task });
      }
    }
    return { list: toList(next) };
  }));

  router.post("/lists/:id/tasks", command(onBoard("list"), async (w) => {
    const input = parse(w.body, { title: TASK_FIELDS.title });
    const list = await openList(w, w.req.params.id);
    await checkLimit(w.q, "tasks", "board_id", w.board.id, 5000, "tasks on a board, archived ones included");
    const position = await place(w.q, "tasks", "list_id", list.id, { atEnd: true });
    const { last_number: number } = (await w.q(
      "UPDATE tickln.boards SET last_number = last_number + 1 WHERE id = $1 RETURNING last_number", [w.board.id])).rows[0];
    const { rows } = await w.q(
      `INSERT INTO tickln.tasks (board_id, list_id, number, position, title, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [w.board.id, list.id, number, position, input.title, w.user.id]);
    await addActivity(w, rows[0].id, "created", { listId: list.id });
    return { task: await announceTask(w, rows[0].id) };
  }));

  router.get("/tasks/:id", async (req, res) => {
    res.json(await db.snapshot(async (q) => {
      await boardAccess(q, "task", req.params.id, req.session.user.id);
      const comments = await q("SELECT * FROM tickln.comments WHERE task_id = $1 ORDER BY created_at, id", [req.params.id]);
      const activity = await q("SELECT * FROM tickln.activity WHERE task_id = $1 ORDER BY created_at DESC, id LIMIT 200", [req.params.id]);
      return { task: await getTask(q, req.params.id), comments: comments.rows.map(toComment), activity: activity.rows.map(toActivity) };
    }));
  });

  router.patch("/tasks/:id", command(onBoard("task"), async (w) => {
    const { version, ...input } = parse(w.body, { version: seenVersion }, TASK_FIELDS);
    if (!Object.keys(input).length) throw invalid({ body: "There is nothing to change." });
    const { rows } = await w.q("SELECT field_versions FROM tickln.tasks WHERE id = $1", [w.req.params.id]);
    const task = await getTask(w.q, w.req.params.id);
    const fields = Object.keys(input).filter((f) => !same(input[f], task[f]));

    // Only a change of the same field by somebody else is a conflict. Edits of different fields both stay.
    if (version > task.version || fields.some((f) => (rows[0].field_versions[f] ?? 1) > version)) {
      throw new ApiError(409, "TASK_STALE", "Somebody else changed this task in the meantime.", { current: task });
    }
    if (!fields.length) return { task };
    if (fields.includes("assigneeIds")) await checkAll(w, "members", "user_id", input.assigneeIds, "assigneeIds", "Only members of this workspace can be assigned.");
    if (fields.includes("labelIds")) await checkAll(w, "labels", "id", input.labelIds, "labelIds", "This label doesn't exist any more.");
    if (input.archived === false && fields.includes("archived")) await openList(w, task.listId);

    const sets = [];
    const params = [task.id, JSON.stringify(Object.fromEntries(fields.map((f) => [f, task.version + 1])))];
    for (const f of fields.filter((f) => COLUMN[f])) {
      params.push(f === "checklist" ? JSON.stringify(input[f]) : input[f]);
      sets.push(`, ${COLUMN[f]} = $${params.length}`);
    }
    await w.q(
      `UPDATE tickln.tasks SET version = version + 1, updated_at = now(), field_versions = field_versions || $2::jsonb${sets.join("")} WHERE id = $1`, params);
    if (fields.includes("assigneeIds")) await replaceLinks(w.q, "task_assignees", "user_id", task.id, input.assigneeIds);
    if (fields.includes("labelIds")) await replaceLinks(w.q, "task_labels", "label_id", task.id, input.labelIds);
    for (const f of fields) await addActivity(w, task.id, ...describe(f, task[f], input[f]));
    return { task: await announceTask(w, task.id) };
  }));

  router.post("/tasks/:id/move", command(onBoard("task"), async (w) => {
    const input = parse(w.body, { listId: id("The list"), afterId: nullable(id("The task before")) });
    const task = await getTask(w.q, w.req.params.id);
    if (task.archived) throw new ApiError(409, "TASK_ARCHIVED", "This task is archived. Restore it before you move it.", { current: task });
    if (input.afterId === task.id) throw invalid({ afterId: "A task can't come after itself." });
    const list = await openList(w, input.listId);
    let atEnd = false;
    if (input.afterId) {
      const before = (await w.q("SELECT list_id FROM tickln.tasks WHERE id = $1 AND board_id = $2", [input.afterId, w.board.id])).rows[0];
      if (!before) throw invalid({ afterId: "This task isn't on the board." });
      atEnd = before.list_id !== list.id; // it moved away at the same moment, so the end of the list is the safe place
    }
    const moving = task.listId === list.id ? task : null;
    const position = await place(w.q, "tasks", "list_id", list.id, { afterId: input.afterId, atEnd, moving });
    if (position === null) return { task };
    await w.q(
      "UPDATE tickln.tasks SET list_id = $2, position = $3, version = version + 1, updated_at = now() WHERE id = $1", [task.id, list.id, position]);
    if (task.listId !== list.id) await addActivity(w, task.id, "moved", { from: task.listId, to: list.id });
    return { task: await announceTask(w, task.id) };
  }));

  router.post("/tasks/:id/comments", command(onBoard("task"), async (w) => {
    const input = parse(w.body, { body: text("The comment", 5000) });
    await checkLimit(w.q, "comments", "task_id", w.req.params.id, 1000, "comments on a task");
    const comment = toComment((await w.q("INSERT INTO tickln.comments (task_id, user_id, body) VALUES ($1, $2, $3) RETURNING *", [
      w.req.params.id, w.user.id, input.body])).rows[0]);
    await addEvent(w, w.board.id, "comment", { comment, commentCount: await countComments(w.q, comment.taskId) });
    return { comment };
  }));

  router.delete("/comments/:id", command(onBoard("comment"), async (w) => {
    const comment = (await w.q("SELECT * FROM tickln.comments WHERE id = $1", [w.req.params.id])).rows[0];
    if (!comment) throw new ApiError(404, "NOT_FOUND", "This comment doesn't exist any more.");
    if (comment.user_id !== w.user.id && !atLeast(w.role, "admin")) throw forbidden("You can only delete your own comments.");
    await w.q("DELETE FROM tickln.comments WHERE id = $1", [comment.id]);
    // The event that announced it stays, because numbers may not have a hole, but without the text.
    await w.q(
      `UPDATE tickln.events SET payload = jsonb_set(payload, '{comment,body}', '""')
       WHERE board_id = $1 AND payload->>'type' = 'comment' AND payload->'comment'->>'id' = $2`, [w.board.id, comment.id]);
    await addEvent(w, w.board.id, "comment-removed", {
      id: comment.id, taskId: comment.task_id, commentCount: await countComments(w.q, comment.task_id) });
  }));

  return router;
}

/** Sent with comment events, so that a screen sets the number instead of guessing from what it had. */
const countComments = async (q, taskId) => (await q("SELECT count(*)::int AS n FROM tickln.comments WHERE task_id = $1", [taskId])).rows[0].n;

const seenVersion = (value) => {
  if (!Number.isInteger(value) || value < 1) throw "Send the version of the task you changed.";
  return value;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function openList(w, listId) {
  const { rows } = await w.q("SELECT * FROM tickln.lists WHERE id = $1 AND board_id = $2", [listId, w.board.id]);
  if (!rows[0]) throw invalid({ listId: "This list isn't on the board." });
  if (rows[0].archived) throw new ApiError(409, "LIST_ARCHIVED", "The list is archived. Restore the list first.");
  return rows[0];
}

/**
 * The position right after `afterId` (null = first) among its siblings, or null when `moving` is already there.
 * Archived siblings count too, so that they can come back without a clash. The board must be locked.
 */
async function place(q, table, parent, parentId, { afterId = null, atEnd = false, moving = null }) {
  const { rows } = await q(`SELECT id, position, archived FROM tickln.${table} WHERE ${parent} = $1 ORDER BY position`, [parentId]);
  const others = rows.filter((r) => r.id !== moving?.id);
  const index = atEnd ? others.length : afterId === null ? 0 : others.findIndex((r) => r.id === afterId) + 1;
  if (moving) {
    const now = others.filter((r) => r.position < moving.position).length;
    const between = others.slice(Math.min(now, index), Math.max(now, index));
    if (between.every((r) => r.archived)) return null;
  }
  return generateKeyBetween(others[index - 1]?.position ?? null, others[index]?.position ?? null);
}

async function announceTask(w, taskId) {
  const task = await getTask(w.q, taskId);
  await addEvent(w, w.board.id, "task", { task });
  return task;
}

const addActivity = (w, taskId, kind, data) =>
  w.q("INSERT INTO tickln.activity (task_id, user_id, kind, data) VALUES ($1, $2, $3, $4)", [taskId, w.user.id, kind, JSON.stringify(data)]);

/** What the history says about a changed field: [kind, data]. */
function describe(field, from, to) {
  if (field === "archived") return [to ? "archived" : "restored", {}];
  if (field === "description") return ["description", {}];
  if (field === "checklist") return ["checklist", { done: to.filter((i) => i.done).length, total: to.length }];
  if (field === "assigneeIds" || field === "labelIds") {
    return [field === "labelIds" ? "labels" : "assignees", { added: to.filter((x) => !from.includes(x)), removed: from.filter((x) => !to.includes(x)) }];
  }
  return [field === "dueOn" ? "due" : field, { from, to }];
}

async function checkAll(w, table, column, values, field, message) {
  const { n } = (await w.q(
    `SELECT count(*)::int AS n FROM tickln.${table} WHERE workspace_id = $1 AND ${column} IN (SELECT jsonb_array_elements_text($2::jsonb)::uuid)`,
    [w.board.workspace_id, JSON.stringify(values)])).rows[0];
  if (n !== values.length) throw invalid({ [field]: message });
}

async function replaceLinks(q, table, column, taskId, values) {
  await q(`DELETE FROM tickln.${table} WHERE task_id = $1`, [taskId]);
  await q(
    `INSERT INTO tickln.${table} (task_id, ${column}, ord) SELECT $1, x.value::uuid, x.ord FROM jsonb_array_elements_text($2::jsonb) WITH ORDINALITY AS x(value, ord)`,
    [taskId, JSON.stringify(values)]);
}
