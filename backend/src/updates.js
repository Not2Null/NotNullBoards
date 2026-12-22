import { invalid, Problem } from "./errors.js";

// Only this exact form is a mention. Names and email addresses in a text are ordinary words.
const MENTION = /@\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/g;
export const mentionedIn = (text) => [...new Set([...text.matchAll(MENTION)].map((m) => m[1]))];

/** For `x IN (${IDS("$2")})`: a list of ids sent as one JSON value, which both databases read the same way. */
const IDS = (param) => `SELECT jsonb_array_elements_text(${param}::jsonb)::uuid`;

/** What a person may see: the list, the number and the live message all use this. */
const VISIBLE = `FROM tickln.updates n JOIN tickln.tasks t ON t.id = n.task_id JOIN tickln.boards b ON b.id = t.board_id
  JOIN tickln.workspaces s ON s.id = b.workspace_id AND (s.expires_at IS NULL OR s.expires_at > now())
  JOIN tickln.members m ON m.workspace_id = s.id AND m.user_id = n.user_id`;

/** The people a text mentions and `before` didn't. All of them must be members; who was there already may have left. */
export async function newMentions(w, field, text, before = "") {
  const old = mentionedIn(before);
  const ids = mentionedIn(text).filter((id) => !old.includes(id));
  if (!ids.length) return ids;
  const { rows } = await w.q(`SELECT user_id FROM tickln.members WHERE workspace_id = $1 AND user_id IN (${IDS("$2")})`, [w.board.workspace_id, JSON.stringify(ids)]);
  const members = new Set(rows.map((r) => r.user_id));
  const userIds = ids.filter((id) => !members.has(id));
  if (userIds.length) throw invalid({ [field]: new Problem("MENTION_NOT_A_MEMBER", { userIds }) });
  return ids;
}

/**
 * Writes one row for each of the chosen people. The board is locked and members are read here, so somebody who was
 * removed gets nothing, and whoever does something never hears of it. `people` is a condition on `m.user_id` with $6.
 */
async function add(w, kind, taskId, commentId, people, value) {
  const { rows } = await w.q(
    `INSERT INTO tickln.updates (user_id, actor_id, task_id, comment_id, kind)
     SELECT m.user_id, $2::uuid, $3::uuid, $4::uuid, $5 FROM tickln.members m WHERE m.workspace_id = $1 AND m.user_id <> $2::uuid AND ${people}
     ON CONFLICT DO NOTHING RETURNING user_id`, [w.board.workspace_id, w.user.id, taskId, commentId, kind, value]);
  rows.forEach((r) => w.unread.add(r.user_id));
}

async function mention(w, taskId, commentId, ids) {
  if (!ids.length) return;
  await w.q(`INSERT INTO tickln.mentions (task_id, user_id) SELECT $1, x FROM (${IDS("$2")}) AS ids(x) ON CONFLICT DO NOTHING`, [taskId, JSON.stringify(ids)]);
  await add(w, "mentioned", taskId, commentId, `m.user_id IN (${IDS("$6")})`, JSON.stringify(ids));
}
export const mentionedInDescription = (w, taskId, ids) => mention(w, taskId, null, ids);

/** Mentioned people first: the second statement leaves out everybody who already has a row for this comment. */
export async function commented(w, comment, mentioned) {
  await mention(w, comment.taskId, comment.id, mentioned);
  await add(w, "commented", comment.taskId, comment.id,
    `m.user_id IN (SELECT a.user_id FROM tickln.task_assignees a WHERE a.task_id = $6::uuid UNION SELECT c.user_id FROM tickln.comments c WHERE c.task_id = $6::uuid)`, comment.taskId);
}

/** Somebody who only had "commented" for it is now mentioned, and that is news. Who was mentioned in it before isn't told again. */
export async function commentEdited(w, comment, mentioned) {
  if (mentioned.length) await forget(w, `kind = 'commented' AND comment_id = $1 AND user_id IN (${IDS("$2")})`, [comment.id, JSON.stringify(mentioned)]);
  await mention(w, comment.taskId, comment.id, mentioned);
}

export async function assigned(w, taskId, { added, removed }) {
  if (added.length) await add(w, "assigned", taskId, null, `m.user_id IN (${IDS("$6")})`, JSON.stringify(added));
  if (removed.length) {
    await forget(w, `kind = 'assigned' AND read_at IS NULL AND task_id = $1 AND user_id IN (${IDS("$2")})`, [taskId, JSON.stringify(removed)]);
  }
}

/** Deletes updates and remembers whose number changes. */
export async function forget(w, where, params) {
  const { rows } = await w.q(`DELETE FROM tickln.updates WHERE ${where} RETURNING user_id`, params);
  rows.forEach((r) => w.unread.add(r.user_id));
}

/** Unread updates of several people at once: Map of user id -> number, without those who have none. */
export async function countUnread(q, userIds) {
  const { rows } = await q(
    `SELECT n.user_id, count(*)::int AS unread ${VISIBLE} WHERE n.read_at IS NULL AND n.user_id IN (${IDS("$1")}) GROUP BY n.user_id`, [JSON.stringify(userIds)]);
  return new Map(rows.map((r) => [r.user_id, r.unread]));
}

const EXCERPT = 280;
const toUpdate = (r) => ({
  id: r.id, kind: r.kind, read: r.read, createdAt: r.created_at.toISOString(), actorId: r.actor_id,
  workspace: { id: r.workspace_id, name: r.workspace_name }, board: { id: r.board_id, name: r.board_name, archived: r.board_archived },
  task: { id: r.task_id, number: r.number, title: r.title, archived: r.task_archived },
  // A mention that was cut in the middle would look like broken text.
  comment: r.comment_id && { id: r.comment_id, excerpt: r.cut ? `${r.excerpt.replace(/@(\[[0-9a-f-]{0,36})?$/, "")}…` : r.excerpt },
});

/** One page, newest first, with the names it needs. The people of other workspaces aren't known to the client yet. */
export async function getUpdates(q, userId, { limit, after }) {
  const { rows } = await q(
    `SELECT n.id::text AS id, n.kind, n.read_at IS NOT NULL AS read, n.created_at, n.actor_id, s.id AS workspace_id, s.name AS workspace_name,
       b.id AS board_id, b.name AS board_name, b.archived AS board_archived, t.id AS task_id, t.number, t.title, t.archived AS task_archived,
       c.id AS comment_id, left(c.body, ${EXCERPT}) AS excerpt, length(c.body) > ${EXCERPT} AS cut
     ${VISIBLE} LEFT JOIN tickln.comments c ON c.id = n.comment_id
     WHERE n.user_id = $1 AND ($3::bigint IS NULL OR n.id < $3::bigint) ORDER BY n.id DESC LIMIT $2`, [userId, limit + 1, after]);
  const updates = rows.slice(0, limit).map(toUpdate);
  const ids = [...new Set(updates.flatMap((u) => [u.actorId, ...mentionedIn(u.comment?.excerpt ?? "")]))];
  const people = await q(`SELECT id, name, color FROM tickln.users WHERE id IN (${IDS("$1")}) ORDER BY name, id`, [JSON.stringify(ids)]);
  return {
    updates, people: people.rows.map((r) => ({ userId: r.id, name: r.name, color: r.color })),
    unread: (await countUnread(q, [userId])).get(userId) ?? 0, next: rows.length > limit ? updates.at(-1).id : null,
  };
}
