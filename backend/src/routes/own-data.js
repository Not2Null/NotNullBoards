import { Router } from "express";
import { ApiError, invalid } from "../errors.js";
import { localeOf } from "../mail-texts.js";
import { checkPassword } from "../passwords.js";
import { limiter, MINUTE } from "../rate-limits.js";
import { clearCookie, requireSession } from "../session.js";
import { mentionedIn } from "../updates.js";
import { anyPassword, ids, isId, parse } from "../validate.js";
import { leave, lockBoards } from "./workspaces.js";

const myself = async () => {}; // the session is enough. Deleting the account takes its locks itself, the person last
const MANY = 10_000; // workspaces of one person, so that a request can't be endless

/** What becomes of each workspace when this person goes: it is deleted with them, left, or in the way because nobody else owns it. */
async function whatHappens(q, userId) {
  const { rows } = await q(
    `SELECT w.id, w.name, m.role, (SELECT count(*)::int FROM tickln.members x WHERE x.workspace_id = w.id) AS people,
       (SELECT count(*)::int FROM tickln.members x WHERE x.workspace_id = w.id AND x.role = 'owner' AND x.user_id <> m.user_id) AS other_owners
     FROM tickln.members m JOIN tickln.workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = $1 AND (w.expires_at IS NULL OR w.expires_at > now()) ORDER BY w.id`, [userId]);
  return rows.map((r) => ({ id: r.id, name: r.name, fate: r.people === 1 ? "deleted" : r.role === "owner" && !r.other_owners ? "blocked" : "left" }));
}

const toSession = (current) => (r) => ({
  id: r.id, current: r.token_hash === current, browser: r.browser, system: r.system, createdAt: r.created_at.toISOString(), seenAt: r.seen_at.toISOString() });
const openSessions = "SELECT * FROM tickln.sessions WHERE user_id = $1 AND expires_at > now() ORDER BY seen_at DESC, id";

/** The account page: where somebody is signed in, a copy of their data, and deleting the account. */
export function ownDataRoutes({ db, config, command, mail }) {
  const router = Router();
  const limit = limiter(db);
  const { limits } = config;
  const perPerson = { keyGenerator: (req) => req.session.user.id };

  router.get("/me/account", requireSession, async (req, res) => {
    const { user, hash } = req.session;
    res.json(await db.snapshot(async (q) => ({
      emailConfirmed: user.email_confirmed_at !== null,
      sessions: (await q(openSessions, [user.id])).rows.map(toSession(hash)),
      ifDeleted: user.demo ? [] : await whatHappens(q, user.id),
    })));
  });

  router.delete("/me/sessions/:id", requireSession, command(myself, async (w) => {
    const { id } = w.req.params;
    const { rows } = isId(id) ? await w.q("DELETE FROM tickln.sessions WHERE id = $1 AND user_id = $2 RETURNING token_hash", [id, w.user.id]) : { rows: [] };
    if (!rows.length) throw new ApiError("SESSION_NOT_FOUND");
    w.news.push({ type: "sessions", hashes: [rows[0].token_hash] });
  }));

  router.post("/me/sessions/end-others", requireSession, command(myself, async (w) => {
    const { rows } = await w.q("DELETE FROM tickln.sessions WHERE user_id = $1 AND token_hash <> $2 RETURNING token_hash", [w.user.id, w.req.session.hash]);
    w.news.push({ type: "sessions", hashes: rows.map((r) => r.token_hash) });
  }));

  /** What the person wrote or is responsible for, in the workspaces they belong to. What only others wrote isn't theirs to take along. */
  router.get("/me/export", requireSession, limit("export", limits.register, 60 * MINUTE, perPerson), async (req, res) => {
    const { user, hash } = req.session;
    const data = await db.snapshot(async (q) => {
      const MINE = `JOIN tickln.boards b ON b.id = t.board_id JOIN tickln.workspaces w ON w.id = b.workspace_id
        JOIN tickln.members m ON m.workspace_id = w.id AND m.user_id = $1`;
      const workspaces = await q(
        "SELECT w.name, m.role, m.joined_at FROM tickln.members m JOIN tickln.workspaces w ON w.id = m.workspace_id WHERE m.user_id = $1 ORDER BY m.joined_at, w.id", [user.id]);
      const tasks = await q(
        `SELECT t.*, w.name AS workspace, b.name AS board, l.name AS list, a.user_id IS NOT NULL AS assigned FROM tickln.tasks t ${MINE}
         JOIN tickln.lists l ON l.id = t.list_id LEFT JOIN tickln.task_assignees a ON a.task_id = t.id AND a.user_id = $1
         WHERE t.created_by = $1 OR a.user_id IS NOT NULL ORDER BY t.created_at, t.id`, [user.id]);
      const comments = await q(
        `SELECT c.*, w.name AS workspace, b.name AS board, t.number, t.title FROM tickln.comments c JOIN tickln.tasks t ON t.id = c.task_id ${MINE}
         WHERE c.user_id = $1 ORDER BY c.created_at, c.id`, [user.id]);
      const sessions = await q(openSessions, [user.id]);
      // In a text a mention is an id. A reader outside of Tickln needs the name.
      const ids = [...new Set([...tasks.rows.map((t) => t.description), ...comments.rows.map((c) => c.body)].flatMap(mentionedIn))];
      const people = await q("SELECT id, name FROM tickln.users WHERE id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)", [JSON.stringify(ids)]);
      const names = new Map(people.rows.map((p) => [p.id, p.name || "?"]));
      const readable = (text) => text.replace(/@\[([0-9a-f-]{36})\]/g, (all, id) => (names.has(id) ? `@${names.get(id)}` : all));
      return {
        exportedAt: new Date().toISOString(),
        account: { name: user.name, email: user.email, emailConfirmed: user.email_confirmed_at !== null, createdAt: user.created_at.toISOString() },
        sessions: sessions.rows.map(toSession(hash)),
        workspaces: workspaces.rows.map((r) => ({ name: r.name, role: r.role, joinedAt: r.joined_at.toISOString() })),
        tasks: tasks.rows.map((t) => ({
          workspace: t.workspace, board: t.board, list: t.list, number: t.number, title: t.title, description: readable(t.description), priority: t.priority,
          dueOn: t.due_on, checklist: t.checklist.map(({ text, done }) => ({ text, done })), archived: t.archived,
          createdByMe: t.created_by === user.id, assignedToMe: t.assigned, createdAt: t.created_at.toISOString(), updatedAt: t.updated_at.toISOString() })),
        comments: comments.rows.map((c) => ({
          workspace: c.workspace, board: c.board, taskNumber: c.number, taskTitle: c.title, body: readable(c.body), createdAt: c.created_at.toISOString() })),
      };
    });
    res.set("Content-Disposition", 'attachment; filename="tickln-data.json"').json(data);
  });

  router.post("/me/delete", requireSession, limit("delete", limits.login, 15 * MINUTE, { ...perPerson, skipSuccessfulRequests: true }), command(myself, async (w) => {
    if (w.user.demo) throw new ApiError("DEMO_NO_PASSWORD");
    // What the person was shown and agrees to. Between that and now somebody may have left or joined.
    const { password, ...shown } = parse(w.body, { password: anyPassword, deletes: ids("The workspaces to delete", MANY), leaves: ids("The workspaces to leave", MANY) });
    if (!(await checkPassword(password, w.user.password_hash, config.passwordCost)).ok) throw invalid({ password: "PASSWORD_WRONG" });

    // Workspaces first, then their boards, the person last: whoever assigns somebody holds the board and then needs the row of that person.
    await w.q(
      `SELECT 1 FROM tickln.workspaces WHERE id IN (SELECT workspace_id FROM tickln.members WHERE user_id = $1) ORDER BY id FOR UPDATE`, [w.user.id]);
    const teams = await whatHappens(w.q, w.user.id);
    const blocked = teams.filter((t) => t.fate === "blocked");
    if (blocked.length) throw new ApiError("OWNS_TEAMS", { teams: blocked.map((t) => t.name).join(", ") }, { current: teams });
    const agreed = (fate, list) => list.length === teams.filter((t) => t.fate === fate).length && teams.every((t) => t.fate !== fate || list.includes(t.id));
    if (!agreed("deleted", shown.deletes) || !agreed("left", shown.leaves)) throw new ApiError("ACCOUNT_STALE", {}, { current: teams });
    for (const { id, fate } of teams) {
      if (fate === "left") await leave(w, id, w.user.id);
      else {
        const boardIds = await lockBoards(w, id);
        await w.q("DELETE FROM tickln.workspaces WHERE id = $1", [id]);
        w.news.push({ type: "deleted", workspaceId: id, boardIds });
      }
    }

    const { rows: [now] } = await w.q("SELECT password_hash FROM tickln.users WHERE id = $1 FOR UPDATE", [w.user.id]);
    if (now?.password_hash !== w.user.password_hash) throw invalid({ password: "PASSWORD_WRONG" }); // changed meanwhile
    const joined = await whatHappens(w.q, w.user.id); // in this very moment. From here on nobody can: the row of the person is held
    if (joined.length) throw new ApiError("ACCOUNT_STALE", {}, { current: [...teams, ...joined] });

    const { rows: sessions } = await w.q("DELETE FROM tickln.sessions WHERE user_id = $1 RETURNING token_hash", [w.user.id]);
    w.news.push({ type: "sessions", hashes: sessions.map((r) => r.token_hash) });
    for (const table of ["mail_links", "mutations", "updates"]) await w.q(`DELETE FROM tickln.${table} WHERE user_id = $1`, [w.user.id]);
    // Old tickets that turn up later must not bring the person back.
    await w.q("UPDATE tickln.legacy_copies SET new_id = NULL WHERE kind = 'user' AND new_id = $1", [w.user.id]);
    const { rows: [{ wrote }] } = await w.q(
      `SELECT EXISTS (SELECT 1 FROM tickln.tasks WHERE created_by = $1) OR EXISTS (SELECT 1 FROM tickln.comments WHERE user_id = $1)
         OR EXISTS (SELECT 1 FROM tickln.activity WHERE user_id = $1) OR EXISTS (SELECT 1 FROM tickln.mentions WHERE user_id = $1) AS wrote`, [w.user.id]);
    await w.q(wrote
      ? `UPDATE tickln.users SET name = '', email = NULL, password_hash = NULL, email_confirmed_at = NULL, color = '#57534e', deleted_at = now() WHERE id = $1`
      : "DELETE FROM tickln.users WHERE id = $1", [w.user.id]);

    clearCookie(config, w.req.res);
    w.after = () => mail.send("accountDeleted", { to: w.user.email, locale: localeOf(w.req) });
  }, { secret: true }));

  return router;
}
