import { randomBytes } from "node:crypto";

const line = (level, message, fields) => JSON.stringify({ time: new Date().toISOString(), level, message, ...fields });

/** What helps to find the cause. The database also reports `detail` and `where`, which can hold what people wrote or their address. */
const about = (err) => (err instanceof Error
  ? { name: err.name, code: err.code, message: err.message, table: err.table, constraint: err.constraint, at: err.stack?.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 8).map((l) => l.trim()) }
  : { message: String(err) });

/** One JSON object per line, for people with `grep` and for every log service. Never bodies, tokens, addresses or names. */
export const log = {
  info: (message, fields) => console.log(line("info", message, fields)),
  warn: (message, fields) => console.warn(line("warn", message, fields)),
  error: (message, err, fields) => console.error(line("error", message, { ...fields, ...(err !== undefined && err !== null && { error: about(err) }) })),
};

/**
 * Gives every request an id, which the answer carries as X-Request-Id, and writes one line when it is over.
 * The line has the route ("/invites/:token"), not the address that was called: that one can hold a secret.
 */
export function requestLog({ enabled = true } = {}) {
  return (req, res, next) => {
    req.id = randomBytes(6).toString("hex");
    res.set("X-Request-Id", req.id);
    if (!enabled) return next();
    const start = performance.now();
    res.once("close", () => {
      const done = res.writableFinished;
      // Everything is under /api. Express has forgotten that part by now when the request ended with an error.
      const path = req.route?.path;
      const route = path ? (path.startsWith("/api") ? path : `/api${path}`) : null;
      if (done && res.statusCode < 400 && route?.startsWith("/api/health")) return; // asked every few seconds, and says nothing when all is well
      const fields = { id: req.id, method: req.method, route, status: done ? res.statusCode : null, ms: Math.round((performance.now() - start) * 10) / 10, user: req.session?.user.id };
      if (!done) fields.aborted = true;
      log.info("request", fields);
    });
    next();
  };
}
