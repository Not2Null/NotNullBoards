import { createHash } from "node:crypto";
import { rateLimit } from "express-rate-limit";
import { ApiError } from "./errors.js";
import { log } from "./log.js";

export const MINUTE = 60_000;

/** Makes limits: `limiter(db)(name, most tries, in how long, options)`. */
export const limiter = (db) => (name, max, windowMs, options = {}) => rateLimit({
  windowMs, limit: max, standardHeaders: "draft-7", legacyHeaders: false, validate: { xForwardedForHeader: false }, store: new RateLimitStore(db, name),
  handler: (req, res, next) => next(new ApiError("TOO_MANY_TRIES", { seconds: Math.max(1, Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000)) })),
  ...options,
});

/** Counts tries in the database, so that all processes share one count. For express-rate-limit. */
export class RateLimitStore {
  localKeys = false;

  constructor(db, name) {
    Object.assign(this, { db, name });
  }
  init({ windowMs }) {
    this.windowMs = windowMs;
  }
  key(key) {
    return createHash("sha256").update(`${this.name} ${key}`).digest("hex");
  }
  async increment(key) {
    // One statement, so that two tries at the same moment both count. The clock is the database's.
    const { rows } = await this.db.query(
      `INSERT INTO tickln.rate_limits AS r (key, hits, resets_at) VALUES ($1, 1, now() + $2::int * interval '1 millisecond')
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN r.resets_at <= now() THEN 1 ELSE r.hits + 1 END,
         resets_at = CASE WHEN r.resets_at <= now() THEN excluded.resets_at ELSE r.resets_at END
       RETURNING hits, (extract(epoch FROM resets_at - now()) * 1000)::float8 AS left_ms`, [this.key(key), this.windowMs]);
    return { totalHits: rows[0].hits, resetTime: new Date(Date.now() + rows[0].left_ms) };
  }
  /** Runs after the answer has gone out, where an error could reach nobody. */
  async decrement(key) {
    await this.db.query("UPDATE tickln.rate_limits SET hits = greatest(hits - 1, 0) WHERE key = $1", [this.key(key)])
      .catch((err) => log.error("A successful try stays counted", err));
  }
  async resetKey(key) {
    await this.db.query("DELETE FROM tickln.rate_limits WHERE key = $1", [this.key(key)]);
  }
}