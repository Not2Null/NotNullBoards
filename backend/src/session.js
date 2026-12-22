import { createHash, randomBytes } from "node:crypto";
import { ApiError } from "./errors.js";

export const COOKIE = "tickln_session";
export const hashToken = (token) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export const toUser = (row) => ({ id: row.id, name: row.name, email: row.email, color: row.color, demo: row.demo });

function readToken(cookieHeader = "") {
  return new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(cookieHeader)?.[1] ?? null;
}

/** The signed-in user for a Cookie header, or null. Used for HTTP requests and sockets alike. */
export async function findSession(db, cookieHeader) {
  const token = readToken(cookieHeader);
  if (!token) return null;
  const hash = hashToken(token);
  const { rows } = await db.query(
    `SELECT u.*, s.expires_at AS session_expires_at, s.seen_at < now() - interval '10 minutes' AS stale FROM tickln.sessions s JOIN tickln.users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.deleted_at IS NULL`, [hash]);
  if (rows[0]?.stale) await db.query("UPDATE tickln.sessions SET seen_at = now() WHERE token_hash = $1", [hash]); // "last seen" needs no more than that
  return rows[0] ? { hash, user: rows[0], expiresAt: rows[0].session_expires_at } : null;
}

const BROWSERS = [["Edge", /\bEdgA?(iOS)?\//], ["Opera", /\bOPR\//], ["Samsung Internet", /SamsungBrowser\//], ["Firefox", /(Firefox|FxiOS)\//], ["Chrome", /(Chrome|CriOS)\//], ["Safari", /Safari\//]];
const SYSTEMS = [["iPhone", /iPhone/], ["iPad", /iPad/], ["Android", /Android/], ["ChromeOS", /CrOS/], ["Windows", /Windows/], ["macOS", /Macintosh/], ["Linux", /Linux/]];
/** Enough to recognise one's own devices. The rest of the header isn't kept. */
export function deviceOf(userAgent = "") {
  const first = (names) => names.find(([, sign]) => sign.test(userAgent))?.[0] ?? null;
  return { browser: first(BROWSERS), system: first(SYSTEMS) };
}

const cookieOptions = (config) => ({ httpOnly: true, sameSite: "lax", secure: config.production, path: "/" });

/** Starts a session and ends the one this browser had before. */
export async function startSession(q, config, req, res, userId, lifetime = config.sessionMs) {
  const token = newToken();
  if (req.session) await q("DELETE FROM tickln.sessions WHERE token_hash = $1", [req.session.hash]);
  const { browser, system } = deviceOf(req.headers["user-agent"]);
  await q("INSERT INTO tickln.sessions (token_hash, user_id, expires_at, browser, system) VALUES ($1, $2, $3, $4, $5)", [
    hashToken(token), userId, new Date(Date.now() + lifetime), browser, system]);
  res.cookie(COOKIE, token, { ...cookieOptions(config), maxAge: lifetime });
}
export const clearCookie = (config, res) => res.clearCookie(COOKIE, cookieOptions(config));

export function requireSession(req, res, next) {
  next(req.session ? undefined : new ApiError("UNAUTHENTICATED"));
}
