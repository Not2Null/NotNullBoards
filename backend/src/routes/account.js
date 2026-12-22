import { Router } from "express";
import { ipKeyGenerator } from "express-rate-limit";
import { createDemo } from "../demo.js";
import { ApiError, invalid } from "../errors.js";
import { localeOf } from "../mail-texts.js";
import { checkPassword, hashPassword, newPassword, refuseOwnWords } from "../passwords.js";
import { limiter, MINUTE } from "../rate-limits.js";
import { clearCookie, requireSession, startSession, toUser } from "../session.js";
import { sendLink } from "./recovery.js";
import { anyPassword, COLORS, email, hexColor, parse, text } from "../validate.js";

export function accountRoutes({ db, live, config, command, mail }) {
  const router = Router();
  const limit = limiter(db);
  const { limits } = config;
  // Counted per address and account, so that nobody can lock another person out.
  const perAccount = limit("account", limits.login, 15 * MINUTE, {
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip)} ${String(req.body?.email).trim().toLowerCase().slice(0, 254)}`,
  });
  const perPerson = limit("person", limits.login, 15 * MINUTE, { skipSuccessfulRequests: true, keyGenerator: (req) => req.session.user.id });

  router.post("/auth/register", limit("register", limits.register, 60 * MINUTE), async (req, res) => {
    const input = parse(req.body, { name: text("Name", 80), email, password: newPassword });
    refuseOwnWords(input.password, input, "password");
    const hash = await hashPassword(input.password, config.passwordCost);
    const user = await db.tx(async (q) => {
      const { rows } = await q(
        `INSERT INTO tickln.users (name, email, password_hash, color) VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING RETURNING *`,
        [input.name, input.email, hash, COLORS[Math.floor(Math.random() * COLORS.length)]]);
      if (!rows[0]) throw invalid({ email: "EMAIL_TAKEN" }, "EMAIL_TAKEN");
      await startSession(q, config, req, res, rows[0].id);
      return rows[0];
    });
    const locale = localeOf(req);
    mail.later("confirm", () => sendLink({ db, config, mail }, "confirm", user, locale));
    if (req.session) await live.tell([{ type: "sessions", hashes: [req.session.hash] }]);
    res.json({ user: toUser(user) });
  });

  router.post("/auth/login", limit("address", limits.address, 15 * MINUTE), perAccount, async (req, res) => {
    const input = parse(req.body, { email: (v) => text("Email", 254)(v).toLowerCase(), password: anyPassword });
    const user = (await db.query("SELECT * FROM tickln.users WHERE email = $1", [input.email])).rows[0];
    const { ok, old } = await checkPassword(input.password, user?.password_hash, config.passwordCost);
    if (!ok) throw new ApiError("BAD_CREDENTIALS");
    const renewed = old && (await hashPassword(input.password, config.passwordCost));
    await db.tx(async (q) => {
      // Only if it is still the same: the password may have been changed meanwhile.
      if (renewed) await q("UPDATE tickln.users SET password_hash = $2 WHERE id = $1 AND password_hash = $3", [user.id, renewed, user.password_hash]);
      await startSession(q, config, req, res, user.id);
    });
    if (req.session) await live.tell([{ type: "sessions", hashes: [req.session.hash] }]);
    res.json({ user: toUser(user) });
  });

  router.post("/auth/logout", async (req, res) => {
    if (req.session) {
      await db.query("DELETE FROM tickln.sessions WHERE token_hash = $1", [req.session.hash]);
      await live.tell([{ type: "sessions", hashes: [req.session.hash] }]);
    }
    clearCookie(config, res);
    res.status(204).end();
  });

  router.post("/demo", limit("demo", limits.demo, 60 * MINUTE), async (req, res) => {
    const demo = await db.tx(async (q) => {
      const made = await createDemo(q, config);
      await startSession(q, config, req, res, made.user.id, config.demoMs);
      return made;
    });
    if (req.session) await live.tell([{ type: "sessions", hashes: [req.session.hash] }]);
    res.json({ user: toUser(demo.user), workspaceId: demo.workspaceId, boardId: demo.boardId });
  });

  router.get("/me", requireSession, async (req, res) => {
    const { rows } = await db.query(
      `SELECT w.id, w.name, m.role FROM tickln.members m JOIN tickln.workspaces w ON w.id = m.workspace_id
       WHERE m.user_id = $1 AND (w.expires_at IS NULL OR w.expires_at > now()) ORDER BY m.joined_at, w.id`, [req.session.user.id]);
    res.json({ user: toUser(req.session.user), workspaces: rows });
  });

  /** What only the account page needs. */
  router.get("/me/account", requireSession, async (req, res) => {
    res.json({ emailConfirmed: req.session.user.email_confirmed_at !== null });
  });

  const myself = async () => {}; // changes to one's own account need the session and nothing else

  router.patch("/me", requireSession, command(myself, async (w) => {
    const input = parse(w.body, {}, { name: text("Name", 80), color: hexColor });
    const user = (await w.q(
      "UPDATE tickln.users SET name = coalesce($2, name), color = coalesce($3, color) WHERE id = $1 RETURNING *",
      [w.user.id, input.name ?? null, input.color ?? null])).rows[0];
    const { rows } = await w.q("SELECT workspace_id FROM tickln.members WHERE user_id = $1", [w.user.id]);
    w.news.push(...rows.map((r) => ({ type: "workspace", id: r.workspace_id })));
    return { user: toUser(user) };
  }));

  router.post("/me/password", requireSession, perPerson, command(myself, async (w) => {
    if (w.user.demo) throw new ApiError("DEMO_NO_PASSWORD");
    const input = parse(w.body, { current: anyPassword, next: newPassword });
    const { password_hash: old } = (await w.q("SELECT password_hash FROM tickln.users WHERE id = $1 FOR UPDATE", [w.user.id])).rows[0];
    if (!(await checkPassword(input.current, old, config.passwordCost)).ok) throw invalid({ current: "PASSWORD_WRONG" });
    refuseOwnWords(input.next, w.user, "next");
    await w.q("UPDATE tickln.users SET password_hash = $2 WHERE id = $1", [w.user.id, await hashPassword(input.next, config.passwordCost)]);
    const { rows } = await w.q("DELETE FROM tickln.sessions WHERE user_id = $1 AND token_hash <> $2 RETURNING token_hash", [
      w.user.id, w.req.session.hash]);
    w.news.push({ type: "sessions", hashes: rows.map((r) => r.token_hash) });
    w.after = () => mail.send("passwordChanged", { to: w.user.email, locale: localeOf(w.req), link: `${config.publicUrl}/sign-in` });
  }, { secret: true }));

  return router;
}
