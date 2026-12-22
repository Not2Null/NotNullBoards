import { Router } from "express";
import { generateNKeysBetween } from "fractional-indexing";
import { getTask, toBoard, toLabel, toList, toMember } from "../board-data.js";
import { ApiError, invalid, Problem } from "../errors.js";
import { hashToken, newToken, requireSession } from "../session.js";
import { forget } from "../updates.js";
import { COLORS, id, isId, LABEL_COLORS, nullable, oneOf, parse, starterLists, text } from "../validate.js";
import { addEvent, atLeast, checkLimit, inWorkspace, lockMyself, membership, uniqueName } from "../work.js";

const INVITE_DAYS = 7;
const INVITE_ROLES = ["admin", "member", "viewer"];
const toWorkspace = (r) => ({ id: r.id, name: r.name });
const toInvite = (r) => ({ id: r.id, role: r.role, boardId: r.board_id, createdBy: r.created_by, expiresAt: r.expires_at.toISOString() });
const name = text("Name", 80);
const labelName = text("Name", 40);
const MEMBER = "SELECT m.*, u.name, u.color FROM tickln.members m JOIN tickln.users u ON u.id = m.user_id";

export function workspaceRoutes({ db, command }) {
  const router = Router();
  const changed = (w) => w.news.push({ type: "workspace", id: w.workspace.id });

  // The token comes in the body, here and for joining: addresses end up in the logs of web servers and proxies.
  router.post("/invites/preview", async (req, res) => {
    const invite = await findInvite((sql, params) => db.query(sql, params), req.body?.token);
    // Anybody with the link sees this, so it has names and no ids.
    res.json({
      inviterName: invite.inviter_name, workspaceName: invite.workspace_name, boardName: invite.board_name, role: invite.role, expiresAt: invite.expires_at.toISOString() });
  });

  router.use(["/workspaces", "/invites"], requireSession);

  // With a board name it makes the workspace and its first board together, or neither.
  router.post("/workspaces", command(lockMyself, async (w) => {
    const input = parse(w.body, { name }, { boardName: text("The board name", 80), lists: starterLists });
    if (input.lists && !input.boardName) throw invalid({ boardName: new Problem("EMPTY", {}, "The board name") });
    await checkLimit(w.q, "LIMIT_WORKSPACES", "members", "user_id", w.user.id, 100);
    // What a sample person makes is removed together with that person.
    const workspace = (await w.q("INSERT INTO tickln.workspaces (name, expires_at) VALUES ($1, $2) RETURNING *", [
      input.name, w.user.expires_at])).rows[0];
    await w.q("INSERT INTO tickln.members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [workspace.id, w.user.id]);
    w.news.push({ type: "joined", workspaceId: workspace.id, userId: w.user.id });
    return { workspace: toWorkspace(workspace), ...(input.boardName && (await createBoard(w.q, workspace.id, input.boardName, input.lists))) };
  }));

  router.get("/workspaces/:id", async (req, res) => {
    res.json(await db.snapshot(async (q) => {
      const workspace = await membership(q, req.params.id, req.session.user.id);
      const of = [workspace.id];
      const members = await q(`${MEMBER} WHERE m.workspace_id = $1 ORDER BY m.joined_at, m.user_id`, of);
      const boards = await q("SELECT * FROM tickln.boards WHERE workspace_id = $1 ORDER BY created_at, id", of);
      const labels = await q("SELECT * FROM tickln.labels WHERE workspace_id = $1 ORDER BY created_at, id", of);
      // People who left but whose name still belongs to tasks, comments, history or a mention.
      const former = await q(
        `SELECT u.id AS user_id, u.name, u.color FROM tickln.users u
         WHERE NOT EXISTS (SELECT 1 FROM tickln.members m WHERE m.workspace_id = $1 AND m.user_id = u.id) AND u.id IN (
           SELECT t.created_by FROM tickln.tasks t JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1
           UNION SELECT c.user_id FROM tickln.comments c JOIN tickln.tasks t ON t.id = c.task_id JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1
           UNION SELECT a.user_id FROM tickln.activity a JOIN tickln.tasks t ON t.id = a.task_id JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1
           UNION SELECT x.user_id FROM tickln.mentions x JOIN tickln.tasks t ON t.id = x.task_id JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1)
         ORDER BY u.name`, of);
      return {
        workspace: toWorkspace(workspace), members: members.rows.map(toMember), boards: boards.rows.map(toBoard), labels: labels.rows.map(toLabel),
        formerMembers: former.rows.map((r) => ({ userId: r.user_id, name: r.name, color: r.color })),
      };
    }));
  });

  router.patch("/workspaces/:id", command(inWorkspace("admin"), async (w) => {
    const input = parse(w.body, { name });
    await w.q("UPDATE tickln.workspaces SET name = $2 WHERE id = $1", [w.workspace.id, input.name]);
    changed(w);
    return { workspace: { id: w.workspace.id, name: input.name } };
  }));

  router.delete("/workspaces/:id", command(inWorkspace("owner"), async (w) => {
    const boards = await lockBoards(w);
    await w.q("DELETE FROM tickln.workspaces WHERE id = $1", [w.workspace.id]);
    w.news.push({ type: "deleted", workspaceId: w.workspace.id, boardIds: boards });
  }));

  router.patch("/workspaces/:id/members/:userId", command(inWorkspace("admin"), async (w) => {
    const { role } = parse(w.body, { role: oneOf("Role", ["owner", "admin", "member", "viewer"]) });
    const target = await findMember(w);
    if (w.role !== "owner" && (atLeast(target.role, "admin") || atLeast(role, "admin"))) {
      throw new ApiError("ONLY_OWNER_CHANGES_ADMINS");
    }
    if (target.role === "owner" && role !== "owner") await keepAnOwner(w);
    await w.q("UPDATE tickln.members SET role = $3 WHERE workspace_id = $1 AND user_id = $2", [w.workspace.id, target.user_id, role]);
    if (role !== target.role) {
      // Somebody with fewer rights must not get the old ones back by leaving and opening a link they still have.
      const above = atLeast(role, target.role) ? [] : INVITE_ROLES.filter((r) => !atLeast(role, r));
      await w.q(
        `DELETE FROM tickln.invites WHERE workspace_id = $1 AND (created_by = $2 OR role IN (SELECT jsonb_array_elements_text($3::jsonb)))`,
        [w.workspace.id, target.user_id, JSON.stringify(above)]);
    }
    changed(w);
    return { member: toMember({ ...target, role }) };
  }, {
    // The name belongs to somebody else, who may delete their account while the answer is remembered.
    remember: ({ member: { userId, role } }) => ({ member: { userId, role } }),
    async again(w, { member }) {
      const { rows } = await w.q("SELECT name, color FROM tickln.users WHERE id = $1", [member.userId]);
      return { member: toMember({ name: "", color: COLORS[0], ...rows[0], user_id: member.userId, role: member.role }) };
    },
  }));

  // Everybody may leave, viewers too. Removing somebody else needs an admin.
  router.delete("/workspaces/:id/members/:userId", command(inWorkspace("viewer"), async (w) => {
    const leaving = w.req.params.userId.toLowerCase() === w.user.id;
    if (!leaving && !atLeast(w.role, "admin")) throw new ApiError("ROLE_TOO_LOW");
    const target = await findMember(w);
    if (!leaving && w.role !== "owner" && atLeast(target.role, "admin")) throw new ApiError("ONLY_OWNER_REMOVES_ADMINS");
    if (target.role === "owner") await keepAnOwner(w);
    await leave(w, w.workspace.id, target.user_id, { removed: !leaving });
  }));

  // Without the token: an admin could pass on a link for admins, which only an owner may give out.
  router.get("/workspaces/:id/invites", async (req, res) => {
    const invites = await db.snapshot(async (q) => {
      const workspace = await membership(q, req.params.id, req.session.user.id);
      if (!atLeast(workspace.role, "admin")) throw new ApiError("ROLE_TOO_LOW");
      return q("SELECT * FROM tickln.invites WHERE workspace_id = $1 AND expires_at > now() ORDER BY expires_at DESC, id", [workspace.id]);
    });
    res.json({ invites: invites.rows.map(toInvite) });
  });

  router.delete("/workspaces/:id/invites/:inviteId", command(inWorkspace("admin"), async (w) => {
    const { inviteId } = w.req.params;
    const gone = isId(inviteId) && (await w.q("DELETE FROM tickln.invites WHERE workspace_id = $1 AND id = $2 RETURNING id", [w.workspace.id, inviteId])).rows[0];
    if (!gone) throw new ApiError("INVITE_NOT_FOUND");
  }));

  router.post("/workspaces/:id/invites", command(inWorkspace("admin"), async (w) => {
    const { role, boardId = null } = parse(w.body, { role: oneOf("Role", INVITE_ROLES) }, { boardId: nullable(id("The board")) });
    if (role === "admin" && w.role !== "owner") throw new ApiError("ONLY_OWNER_INVITES_ADMINS");
    if (boardId) {
      const { rows } = await w.q("SELECT 1 FROM tickln.boards WHERE id = $1 AND workspace_id = $2 AND NOT archived", [boardId, w.workspace.id]);
      if (!rows.length) throw invalid({ boardId: "BOARD_NOT_HERE" });
    }
    await w.q("DELETE FROM tickln.invites WHERE workspace_id = $1 AND expires_at < now()", [w.workspace.id]);
    await checkLimit(w.q, "LIMIT_INVITES", "invites", "workspace_id", w.workspace.id, 100);
    const token = newToken();
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    const { rows } = await w.q("INSERT INTO tickln.invites (token_hash, workspace_id, role, created_by, expires_at, board_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *", [
      hashToken(token), w.workspace.id, role, w.user.id, expiresAt, boardId]);
    return { invite: { ...toInvite(rows[0]), token } };
  }, {
    // The remembered answer has no link in it. Whoever asks again didn't get the first one, so the same invitation gets a new link.
    remember: ({ invite: { token, ...invite } }) => ({ invite }),
    again: async (w, { invite }) => {
      const token = newToken();
      const { rows } = await w.q("UPDATE tickln.invites SET token_hash = $3 WHERE id = $1 AND workspace_id = $2 AND expires_at > now() RETURNING *", [
        invite.id, w.workspace.id, hashToken(token)]);
      if (!rows[0]) throw new ApiError("INVITE_NOT_FOUND");
      return { invite: { ...toInvite(rows[0]), token } };
    },
  }));

  router.post("/invites/join", command(async (w) => {
    w.invite = await findInvite(w.q, w.body?.token);
    // Lock the workspace, then look again: the link may have been withdrawn while this waited.
    await w.q("SELECT 1 FROM tickln.workspaces WHERE id = $1 FOR UPDATE", [w.invite.workspace_id]);
    w.invite = await findInvite(w.q, w.body?.token);
    await lockMyself(w);
  }, async (w) => {
    const { workspace_id: workspaceId, role, workspace_expires_at: end } = w.invite;
    if (w.user.demo && !end) throw new ApiError("DEMO_CANT_JOIN");
    const { rows } = await w.q(
      `INSERT INTO tickln.members (workspace_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING role`,
      [workspaceId, w.user.id, role]);
    if (rows.length) {
      // A sample person lives at least as long as every sample workspace they are in.
      if (w.user.demo) await w.q("UPDATE tickln.users SET expires_at = greatest(expires_at, $2) WHERE id = $1", [w.user.id, end]);
      w.news.push({ type: "joined", workspaceId, userId: w.user.id }, { type: "workspace", id: workspaceId });
    }
    return { workspaceId, boardId: w.invite.open_board };
  }));

  router.post("/workspaces/:id/labels", command(inWorkspace("member"), async (w) => {
    const input = parse(w.body, { name: labelName, color: oneOf("Colour", LABEL_COLORS) });
    await checkLimit(w.q, "LIMIT_LABELS", "labels", "workspace_id", w.workspace.id, 100);
    const { rows } = await uniqueName(
      w.q("INSERT INTO tickln.labels (workspace_id, name, color) VALUES ($1, $2, $3) RETURNING *", [w.workspace.id, input.name, input.color]));
    changed(w);
    return { label: toLabel(rows[0]) };
  }));

  router.patch("/workspaces/:id/labels/:labelId", command(inWorkspace("member"), async (w) => {
    const input = parse(w.body, {}, { name: labelName, color: oneOf("Colour", LABEL_COLORS) });
    if (!isId(w.req.params.labelId)) throw new ApiError("LABEL_NOT_FOUND");
    const { rows } = await uniqueName(
      w.q("UPDATE tickln.labels SET name = coalesce($3, name), color = coalesce($4, color) WHERE id = $2 AND workspace_id = $1 RETURNING *", [
        w.workspace.id, w.req.params.labelId, input.name ?? null, input.color ?? null]));
    if (!rows[0]) throw new ApiError("LABEL_NOT_FOUND");
    changed(w);
    return { label: toLabel(rows[0]) };
  }));

  router.delete("/workspaces/:id/labels/:labelId", command(inWorkspace("member"), async (w) => {
    if (!isId(w.req.params.labelId)) throw new ApiError("LABEL_NOT_FOUND");
    await lockBoards(w);
    const { rows: tasks } = await w.q(
      `SELECT x.task_id AS id FROM tickln.task_labels x JOIN tickln.labels l ON l.id = x.label_id
       WHERE x.label_id = $2 AND l.workspace_id = $1`, [w.workspace.id, w.req.params.labelId]);
    const gone = await w.q("DELETE FROM tickln.labels WHERE id = $2 AND workspace_id = $1 RETURNING id", [w.workspace.id, w.req.params.labelId]);
    if (!gone.rows.length) throw new ApiError("LABEL_NOT_FOUND");
    await touchTasks(w, tasks.map((t) => t.id), "labelIds");
    changed(w);
  }));

  router.post("/workspaces/:id/boards", command(inWorkspace("member"), async (w) => {
    const input = parse(w.body, { name }, { lists: starterLists });
    await checkLimit(w.q, "LIMIT_BOARDS", "boards", "workspace_id", w.workspace.id, 100);
    changed(w);
    return createBoard(w.q, w.workspace.id, input.name, input.lists);
  }));

  return router;
}

/** A board with its first lists. Nobody can have it open yet, so there are no events: its numbers start with the first change. */
async function createBoard(q, workspaceId, boardName, lists = []) {
  const board = (await q("INSERT INTO tickln.boards (workspace_id, name) VALUES ($1, $2) RETURNING *", [workspaceId, boardName])).rows[0];
  const positions = generateNKeysBetween(null, null, lists.length);
  const { rows } = await q(
    `INSERT INTO tickln.lists (board_id, name, position, finished)
     SELECT $1, x.name, x.position, x.finished FROM jsonb_to_recordset($2::jsonb) AS x(name text, position text, finished boolean) RETURNING *`,
    [board.id, JSON.stringify(lists.map((l, i) => ({ ...l, position: positions[i] })))]);
  return { board: toBoard(board), lists: rows.map(toList).sort((a, b) => (a.position < b.position ? -1 : 1)) };
}

/** An invitation that still works. An archived board counts as none, and the person lands in the workspace. */
async function findInvite(q, token) {
  const { rows } = await q(
    `SELECT i.*, w.name AS workspace_name, w.expires_at AS workspace_expires_at, u.name AS inviter_name, b.id AS open_board, b.name AS board_name
     FROM tickln.invites i JOIN tickln.workspaces w ON w.id = i.workspace_id JOIN tickln.users u ON u.id = i.created_by
       LEFT JOIN tickln.boards b ON b.id = i.board_id AND NOT b.archived
     WHERE i.token_hash = $1 AND i.expires_at > now() AND (w.expires_at IS NULL OR w.expires_at > now())`, [hashToken(String(token))]);
  if (!rows[0]) throw new ApiError("INVITE_INVALID");
  return rows[0];
}

async function findMember(w) {
  const { userId } = w.req.params;
  const row = isId(userId) && (await w.q(`${MEMBER} WHERE m.workspace_id = $1 AND m.user_id = $2`, [w.workspace.id, userId])).rows[0];
  if (!row) throw new ApiError("MEMBER_NOT_FOUND");
  return row;
}

async function keepAnOwner(w) {
  const { n } = (await w.q("SELECT count(*)::int AS n FROM tickln.members WHERE workspace_id = $1 AND role = 'owner'", [w.workspace.id])).rows[0];
  if (n < 2) throw new ApiError("LAST_OWNER");
}

/** Locks all boards of a workspace, always in the same order, and returns their ids. */
export async function lockBoards(w, workspaceId = w.workspace.id) {
  const { rows } = await w.q("SELECT id FROM tickln.boards WHERE workspace_id = $1 ORDER BY id FOR UPDATE", [workspaceId]);
  return rows.map((r) => r.id);
}

/** Takes somebody out of a workspace that is locked: tasks, updates, links they made and the membership. What they wrote stays. */
export async function leave(w, workspaceId, userId, { removed = false } = {}) {
  const boardIds = await lockBoards(w, workspaceId);
  const { rows } = await w.q(
    `DELETE FROM tickln.task_assignees a USING tickln.tasks t, tickln.boards b
     WHERE a.user_id = $2 AND t.id = a.task_id AND b.id = t.board_id AND b.workspace_id = $1 RETURNING t.id`, [workspaceId, userId]);
  await touchTasks(w, rows.map((r) => r.id), "assigneeIds");
  await forget(w,
    `user_id = $2 AND task_id IN (SELECT t.id FROM tickln.tasks t JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1)`, [workspaceId, userId]);
  // Somebody who was removed must not come back with a link they still have.
  await w.q("DELETE FROM tickln.invites WHERE workspace_id = $1 AND ($2 OR created_by = $3)", [workspaceId, removed, userId]);
  await w.q("DELETE FROM tickln.members WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
  w.news.push({ type: "left", workspaceId, userId, boardIds }, { type: "workspace", id: workspaceId });
}

/** Tasks that lost a member or a label get a new version and a live event. */
async function touchTasks(w, ids, field) {
  for (const id of ids) {
    await w.q(
      `UPDATE tickln.tasks SET version = version + 1, updated_at = now(),
         field_versions = field_versions || jsonb_build_object($2::text, version + 1) WHERE id = $1`, [id, field]);
    const task = await getTask(w.q, id);
    await addEvent(w, task.boardId, "task", { task });
  }
}
