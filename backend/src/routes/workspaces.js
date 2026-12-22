import { Router } from "express";
import { getTask, toBoard, toLabel, toMember } from "../board-data.js";
import { ApiError, forbidden, notFound } from "../errors.js";
import { newToken, requireSession } from "../session.js";
import { isId, LABEL_COLORS, oneOf, parse, text } from "../validate.js";
import { addEvent, atLeast, checkLimit, inWorkspace, membership, uniqueName } from "../work.js";

const INVITE_DAYS = 7;
const INVITE_ROLES = ["admin", "member", "viewer"];
const toWorkspace = (r) => ({ id: r.id, name: r.name });
const toInvite = (r) => ({ id: r.id, role: r.role, createdBy: r.created_by, expiresAt: r.expires_at.toISOString() });
const name = text("Name", 80);
const labelName = text("Name", 40);
const MEMBER = "SELECT m.*, u.name, u.color FROM tickln.members m JOIN tickln.users u ON u.id = m.user_id";

export function workspaceRoutes({ db, command }) {
  const router = Router();
  const changed = (w) => w.after.push((live) => live.workspaceChanged(w.workspace.id));

  router.get("/invites/:token", async (req, res) => {
    const invite = await findInvite((sql, params) => db.query(sql, params), req.params.token);
    res.json({ workspaceName: invite.workspace_name, role: invite.role });
  });

  router.use(["/workspaces", "/invites"], requireSession);

  router.post("/workspaces", command(async () => {}, async (w) => {
    const input = parse(w.body, { name });
    await checkLimit(w.q, "members", "user_id", w.user.id, 100, "workspaces");
    // What a sample person makes is removed together with that person.
    const workspace = (await w.q("INSERT INTO tickln.workspaces (name, expires_at) VALUES ($1, $2) RETURNING *", [
      input.name, w.user.expires_at])).rows[0];
    await w.q("INSERT INTO tickln.members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [workspace.id, w.user.id]);
    w.after.push((live) => live.memberAdded(workspace.id, w.user.id));
    return { workspace: toWorkspace(workspace) };
  }));

  router.get("/workspaces/:id", async (req, res) => {
    res.json(await db.snapshot(async (q) => {
      const workspace = await membership(q, req.params.id, req.session.user.id);
      const of = [workspace.id];
      const members = await q(`${MEMBER} WHERE m.workspace_id = $1 ORDER BY m.joined_at, m.user_id`, of);
      const boards = await q("SELECT * FROM tickln.boards WHERE workspace_id = $1 ORDER BY created_at, id", of);
      const labels = await q("SELECT * FROM tickln.labels WHERE workspace_id = $1 ORDER BY created_at, id", of);
      // People who left but whose name still belongs to tasks, comments or history.
      const former = await q(
        `SELECT u.id AS user_id, u.name, u.color FROM tickln.users u
         WHERE NOT EXISTS (SELECT 1 FROM tickln.members m WHERE m.workspace_id = $1 AND m.user_id = u.id) AND u.id IN (
           SELECT t.created_by FROM tickln.tasks t JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1
           UNION SELECT c.user_id FROM tickln.comments c JOIN tickln.tasks t ON t.id = c.task_id JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1
           UNION SELECT a.user_id FROM tickln.activity a JOIN tickln.tasks t ON t.id = a.task_id JOIN tickln.boards b ON b.id = t.board_id WHERE b.workspace_id = $1)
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
    w.after.push((live) => live.workspaceDeleted(w.workspace.id, boards));
  }));

  router.patch("/workspaces/:id/members/:userId", command(inWorkspace("admin"), async (w) => {
    const { role } = parse(w.body, { role: oneOf("Role", ["owner", "admin", "member", "viewer"]) });
    const target = await findMember(w);
    if (w.role !== "owner" && (atLeast(target.role, "admin") || atLeast(role, "admin"))) {
      throw forbidden("Only an owner can change owners and admins.");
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
  }));

  // Everybody may leave, viewers too. Removing somebody else needs an admin.
  router.delete("/workspaces/:id/members/:userId", command(inWorkspace("viewer"), async (w) => {
    const leaving = w.req.params.userId.toLowerCase() === w.user.id;
    if (!leaving && !atLeast(w.role, "admin")) throw forbidden();
    const target = await findMember(w);
    if (!leaving && w.role !== "owner" && atLeast(target.role, "admin")) throw forbidden("Only an owner can remove owners and admins.");
    if (target.role === "owner") await keepAnOwner(w);

    const boards = await lockBoards(w);
    const { rows } = await w.q(
      `DELETE FROM tickln.task_assignees a USING tickln.tasks t, tickln.boards b
       WHERE a.user_id = $2 AND t.id = a.task_id AND b.id = t.board_id AND b.workspace_id = $1 RETURNING t.id`, [w.workspace.id, target.user_id]);
    await touchTasks(w, rows.map((r) => r.id), "assigneeIds");
    // Somebody who was removed must not come back with a link they still have.
    await w.q("DELETE FROM tickln.invites WHERE workspace_id = $1 AND ($2 OR created_by = $3)", [w.workspace.id, !leaving, target.user_id]);
    await w.q("DELETE FROM tickln.members WHERE workspace_id = $1 AND user_id = $2", [w.workspace.id, target.user_id]);
    w.after.push((live) => live.memberRemoved(w.workspace.id, target.user_id, boards));
    changed(w);
  }));

  // Without the token: an admin could pass on a link for admins, which only an owner may give out.
  router.get("/workspaces/:id/invites", async (req, res) => {
    const invites = await db.snapshot(async (q) => {
      const workspace = await membership(q, req.params.id, req.session.user.id);
      if (!atLeast(workspace.role, "admin")) throw forbidden();
      return q("SELECT * FROM tickln.invites WHERE workspace_id = $1 AND expires_at > now() ORDER BY expires_at DESC, id", [workspace.id]);
    });
    res.json({ invites: invites.rows.map(toInvite) });
  });

  router.delete("/workspaces/:id/invites/:inviteId", command(inWorkspace("admin"), async (w) => {
    const { inviteId } = w.req.params;
    const gone = isId(inviteId) && (await w.q("DELETE FROM tickln.invites WHERE workspace_id = $1 AND id = $2 RETURNING id", [w.workspace.id, inviteId])).rows[0];
    if (!gone) throw notFound("This invitation");
  }));

  router.post("/workspaces/:id/invites", command(inWorkspace("admin"), async (w) => {
    const { role } = parse(w.body, { role: oneOf("Role", INVITE_ROLES) });
    if (role === "admin" && w.role !== "owner") throw forbidden("Only an owner can invite admins.");
    await w.q("DELETE FROM tickln.invites WHERE workspace_id = $1 AND expires_at < now()", [w.workspace.id]);
    await checkLimit(w.q, "invites", "workspace_id", w.workspace.id, 100, "open invitations");
    const token = newToken();
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    const { rows } = await w.q("INSERT INTO tickln.invites (token, workspace_id, role, created_by, expires_at) VALUES ($1, $2, $3, $4, $5) RETURNING *", [
      token, w.workspace.id, role, w.user.id, expiresAt]);
    return { invite: { ...toInvite(rows[0]), token } };
  }));

  router.post("/invites/:token", command(async (w) => {
    w.invite = await findInvite(w.q, w.req.params.token);
    // Lock the workspace, then look again: the link may have been withdrawn while this waited.
    await w.q("SELECT 1 FROM tickln.workspaces WHERE id = $1 FOR UPDATE", [w.invite.workspace_id]);
    w.invite = await findInvite(w.q, w.req.params.token);
  }, async (w) => {
    const { workspace_id: workspaceId, role, workspace_expires_at: end } = w.invite;
    if (w.user.demo && !end) throw new ApiError(403, "DEMO_ACCOUNT", "Sample accounts can't join a real workspace. Create an account first.");
    const { rows } = await w.q(
      `INSERT INTO tickln.members (workspace_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING role`,
      [workspaceId, w.user.id, role]);
    if (rows.length) {
      // A sample person lives at least as long as every sample workspace they are in.
      if (w.user.demo) await w.q("UPDATE tickln.users SET expires_at = greatest(expires_at, $2) WHERE id = $1", [w.user.id, end]);
      w.after.push((live) => live.memberAdded(workspaceId, w.user.id), (live) => live.workspaceChanged(workspaceId));
    }
    return { workspaceId };
  }));

  router.post("/workspaces/:id/labels", command(inWorkspace("member"), async (w) => {
    const input = parse(w.body, { name: labelName, color: oneOf("Colour", LABEL_COLORS) });
    await checkLimit(w.q, "labels", "workspace_id", w.workspace.id, 100, "labels in a workspace");
    const { rows } = await uniqueName(
      w.q("INSERT INTO tickln.labels (workspace_id, name, color) VALUES ($1, $2, $3) RETURNING *", [w.workspace.id, input.name, input.color]),
      "There is already a label with this name.");
    changed(w);
    return { label: toLabel(rows[0]) };
  }));

  router.patch("/workspaces/:id/labels/:labelId", command(inWorkspace("member"), async (w) => {
    const input = parse(w.body, {}, { name: labelName, color: oneOf("Colour", LABEL_COLORS) });
    if (!isId(w.req.params.labelId)) throw notFound("This label");
    const { rows } = await uniqueName(
      w.q("UPDATE tickln.labels SET name = coalesce($3, name), color = coalesce($4, color) WHERE id = $2 AND workspace_id = $1 RETURNING *", [
        w.workspace.id, w.req.params.labelId, input.name ?? null, input.color ?? null]),
      "There is already a label with this name.");
    if (!rows[0]) throw notFound("This label");
    changed(w);
    return { label: toLabel(rows[0]) };
  }));

  router.delete("/workspaces/:id/labels/:labelId", command(inWorkspace("member"), async (w) => {
    if (!isId(w.req.params.labelId)) throw notFound("This label");
    await lockBoards(w);
    const { rows: tasks } = await w.q(
      `SELECT x.task_id AS id FROM tickln.task_labels x JOIN tickln.labels l ON l.id = x.label_id
       WHERE x.label_id = $2 AND l.workspace_id = $1`, [w.workspace.id, w.req.params.labelId]);
    const gone = await w.q("DELETE FROM tickln.labels WHERE id = $2 AND workspace_id = $1 RETURNING id", [w.workspace.id, w.req.params.labelId]);
    if (!gone.rows.length) throw notFound("This label");
    await touchTasks(w, tasks.map((t) => t.id), "labelIds");
    changed(w);
  }));

  router.post("/workspaces/:id/boards", command(inWorkspace("member"), async (w) => {
    const input = parse(w.body, { name });
    await checkLimit(w.q, "boards", "workspace_id", w.workspace.id, 100, "boards in a workspace");
    const { rows } = await w.q("INSERT INTO tickln.boards (workspace_id, name) VALUES ($1, $2) RETURNING *", [w.workspace.id, input.name]);
    changed(w);
    return { board: toBoard(rows[0]) };
  }));

  return router;
}

async function findInvite(q, token) {
  const { rows } = await q(
    `SELECT i.*, w.name AS workspace_name, w.expires_at AS workspace_expires_at
     FROM tickln.invites i JOIN tickln.workspaces w ON w.id = i.workspace_id
     WHERE i.token = $1 AND i.expires_at > now() AND (w.expires_at IS NULL OR w.expires_at > now())`, [String(token).replaceAll("\0", "")]);
  if (!rows[0]) throw new ApiError(404, "INVITE_INVALID", "This invitation has expired or was withdrawn. Ask for a new link.");
  return rows[0];
}

async function findMember(w) {
  const { userId } = w.req.params;
  const row = isId(userId) && (await w.q(`${MEMBER} WHERE m.workspace_id = $1 AND m.user_id = $2`, [w.workspace.id, userId])).rows[0];
  if (!row) throw notFound("This member");
  return row;
}

async function keepAnOwner(w) {
  const { n } = (await w.q("SELECT count(*)::int AS n FROM tickln.members WHERE workspace_id = $1 AND role = 'owner'", [w.workspace.id])).rows[0];
  if (n < 2) throw new ApiError(409, "LAST_OWNER", "A workspace needs an owner. Make somebody else owner first.");
}

/** Locks all boards of the workspace, always in the same order, and returns their ids. */
async function lockBoards(w) {
  const { rows } = await w.q("SELECT id FROM tickln.boards WHERE workspace_id = $1 ORDER BY id FOR UPDATE", [w.workspace.id]);
  return rows.map((r) => r.id);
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
