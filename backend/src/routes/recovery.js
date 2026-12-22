import { Router } from "express";
import { ApiError } from "../errors.js";
import { limiter, MINUTE } from "../rate-limits.js";
import { localeOf } from "../mail-texts.js";
import { hashPassword, newPassword, refuseOwnWords } from "../passwords.js";
import { clearCookie, hashToken, newToken, requireSession } from "../session.js";
import { email, parse } from "../validate.js";

const LIFE = { reset: 30 * MINUTE, confirm: 24 * 60 * MINUTE };
const PAGE = { reset: "reset-password", confirm: "confirm-address" };
const MAIL = { reset: "reset", confirm: "verify" };
const MOST = 3; // links of one kind for one person in an hour, whoever asks for them

const linkToken = (value) => {
  if (typeof value !== "string" || !/^[\w-]{43}$/.test(value)) throw new ApiError("LINK_INVALID");
  return value;
};

/** Makes a link and sends it, or answers false after too many. The token is only in the message; the database has its hash. */
export async function sendLink({ db, config, mail }, kind, user, locale) {
  const token = newToken();
  const made = await db.tx(async (q) => {
    const { rows } = await q("SELECT 1 FROM tickln.users WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", [user.id]); // two requests at once count each other
    if (!rows.length) return false;
    // Nobody can fill somebody else's mailbox. A link that has run out doesn't count, or else a stranger could use up all three and leave the person without one that works.
    const { n } = (await q(
      "SELECT count(*)::int AS n FROM tickln.mail_links WHERE user_id = $1 AND kind = $2 AND created_at > now() - interval '1 hour' AND expires_at > now()", [user.id, kind])).rows[0];
    if (n >= MOST) return false;
    await q("INSERT INTO tickln.mail_links (token_hash, kind, user_id, expires_at) VALUES ($1, $2, $3, $4)", [
      hashToken(token), kind, user.id, new Date(Date.now() + LIFE[kind])]);
    return true;
  });
  // The part after # never leaves the browser, so the token isn't in the log of any web server or proxy.
  // The address is a setting. What the request calls this site (its Host header) is never used.
  if (made) mail.send(MAIL[kind], { to: user.email, locale, link: `${config.publicUrl}/${PAGE[kind]}#${token}` });
  return made;
}

/** A forgotten password, and checking that an address belongs to the person. */
export function recoveryRoutes({ db, live, config, mail }) {
  const router = Router();
  const limit = limiter(db);
  const { limits } = config;
  const use = limit("mail-link", limits.address, 15 * MINUTE);
  const LIVE_LINK = "FROM tickln.mail_links WHERE token_hash = $1 AND kind = $2 AND expires_at > now()";

  /** Uses a link up and answers whose it was. Deleting it is what makes it work once: of two requests at the same moment one finds nothing. */
  async function useUp(q, token, kind) {
    // The person before the link, like everybody who changes a password or deletes an account. The other way round the two would block each other.
    await q(`SELECT 1 FROM tickln.users WHERE id = (SELECT user_id ${LIVE_LINK}) FOR UPDATE`, [hashToken(token), kind]);
    const { rows: [used] } = await q(`DELETE ${LIVE_LINK} RETURNING user_id`, [hashToken(token), kind]);
    if (!used) throw new ApiError("LINK_INVALID");
    return used.user_id;
  }

  router.post("/auth/forgot", limit("forgot", limits.register, 60 * MINUTE), (req, res) => {
    const input = parse(req.body, { email });
    const locale = localeOf(req);
    // The answer goes out before anybody looks whether there is such an account, so it can't tell, not even by how long it takes.
    res.status(204).end();
    mail.later("reset", async () => {
      const { rows: [user] } = await db.query("SELECT id, email FROM tickln.users WHERE email = $1 AND NOT demo", [input.email]);
      if (user) await sendLink({ db, config, mail }, "reset", user, locale);
    });
  });

  /** Lets the page say at once that a link is used up, before somebody thinks of a password. */
  router.post("/auth/reset/check", use, async (req, res) => {
    const token = linkToken(req.body?.token);
    if (!(await db.query(`SELECT 1 ${LIVE_LINK}`, [hashToken(token), "reset"])).rows.length) throw new ApiError("LINK_INVALID");
    res.status(204).end();
  });

  router.post("/auth/reset", use, async (req, res) => {
    const token = linkToken(req.body?.token);
    const input = parse(req.body, { password: newPassword });
    const { rows: [owner] } = await db.query(`SELECT name, email FROM tickln.users WHERE id = (SELECT user_id ${LIVE_LINK})`, [hashToken(token), "reset"]);
    if (!owner) throw new ApiError("LINK_INVALID");
    refuseOwnWords(input.password, owner, "password");
    const hash = await hashPassword(input.password, config.passwordCost);
    const { user, ended } = await db.tx(async (q) => {
      const { rows: [person] } = await q(
        "UPDATE tickln.users SET password_hash = $2, email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = $1 RETURNING *", [await useUp(q, token, "reset"), hash]);
      await q("DELETE FROM tickln.mail_links WHERE user_id = $1 AND kind = 'reset'", [person.id]);
      const { rows } = await q("DELETE FROM tickln.sessions WHERE user_id = $1 RETURNING token_hash", [person.id]);
      const messages = [{ type: "sessions", hashes: rows.map((r) => r.token_hash) }];
      await live.announce(q, messages);
      return { user: person, ended: messages };
    });
    await live.deliver(ended);
    mail.send("passwordChanged", { to: user.email, locale: localeOf(req), link: `${config.publicUrl}/sign-in` });
    // Nobody is signed in by this. The new password has to be typed once more, on the page for it.
    if (req.session?.user.id === user.id) clearCookie(config, res);
    res.status(204).end();
  });

  router.post("/auth/confirm", use, async (req, res) => {
    const token = linkToken(req.body?.token);
    await db.tx(async (q) => {
      const id = await useUp(q, token, "confirm");
      await q("UPDATE tickln.users SET email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE id = $1", [id]);
      await q("DELETE FROM tickln.mail_links WHERE user_id = $1 AND kind = 'confirm'", [id]);
    });
    res.status(204).end();
  });

  router.post("/me/confirm", requireSession, limit("confirm", limits.register, 60 * MINUTE, { keyGenerator: (req) => req.session.user.id }), async (req, res) => {
    const { user } = req.session;
    if (user.demo) throw new ApiError("DEMO_NO_MAIL");
    // They are signed in, so saying that nothing was sent gives nothing away.
    if (!user.email_confirmed_at && !(await sendLink({ db, config, mail }, "confirm", user, localeOf(req)))) throw new ApiError("TOO_MANY_TRIES");
    res.status(204).end();
  });

  return router;
}
