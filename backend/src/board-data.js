export const toBoard = (r) => ({ id: r.id, workspaceId: r.workspace_id, name: r.name, archived: r.archived });
export const toList = (r) => ({ id: r.id, boardId: r.board_id, name: r.name, position: r.position, archived: r.archived, finished: r.finished });
export const toLabel = (r) => ({ id: r.id, name: r.name, color: r.color });
export const toMember = (r) => ({ userId: r.user_id, name: r.name, color: r.color, role: r.role });
export const toComment = (r) => ({ id: r.id, taskId: r.task_id, userId: r.user_id, body: r.body, version: r.version,
  createdAt: r.created_at.toISOString(), editedAt: r.edited_at?.toISOString() ?? null });
export const toActivity = (r) => ({ id: r.id, taskId: r.task_id, userId: r.user_id, kind: r.kind, data: r.data, createdAt: r.created_at.toISOString() });
const toTask = (r) => ({
  id: r.id, number: r.number, boardId: r.board_id, listId: r.list_id, position: r.position, version: r.version,
  title: r.title, description: r.description, priority: r.priority, dueOn: r.due,
  assigneeIds: r.assignees, labelIds: r.labels, checklist: r.checklist.map(({ id, text, done }) => ({ id, text, done })), commentCount: r.comment_count, archived: r.archived,
  createdBy: r.created_by, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(),
});

/** Tasks that match a condition written against `t`. */
export async function getTasks(q, where, params) {
  const { rows } = await q(
    `SELECT t.*, to_char(t.due_on, 'YYYY-MM-DD') AS due,
       coalesce((SELECT jsonb_agg(a.user_id ORDER BY a.ord) FROM tickln.task_assignees a WHERE a.task_id = t.id), '[]') AS assignees,
       coalesce((SELECT jsonb_agg(l.label_id ORDER BY l.ord) FROM tickln.task_labels l WHERE l.task_id = t.id), '[]') AS labels,
       (SELECT count(*)::int FROM tickln.comments c WHERE c.task_id = t.id) AS comment_count
     FROM tickln.tasks t WHERE ${where} ORDER BY t.list_id, t.position`, params);
  return rows.map(toTask);
}
export const getTask = async (q, id) => (await getTasks(q, "t.id = $1", [id]))[0];
