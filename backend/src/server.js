import { createServer } from "node:http";
import express from "express";
import helmet from "helmet";
import { cleanUp } from "./cleanup.js";
import { openDb } from "./db.js";
import { ApiError, toAnswer } from "./errors.js";
import { createLive } from "./live.js";
import { createMailer } from "./mail.js";
import { migrate } from "./migrate.js";
import { accountRoutes } from "./routes/account.js";
import { boardRoutes } from "./routes/boards.js";
import { personalRoutes } from "./routes/mine.js";
import { ownDataRoutes } from "./routes/own-data.js";
import { recoveryRoutes } from "./routes/recovery.js";
import { workspaceRoutes } from "./routes/workspaces.js";
import { findSession } from "./session.js";
import { commands } from "./work.js";

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Opens the database, runs the migrations and listens. Returns { url, app, db, cleanUp, close }. */
export async function startServer(config) {
  const db = config.db ?? (await openDb(config));
  const app = express();
  let httpServer, live, mail, timer;
  try {
    await migrate(db);

    const isAllowedOrigin = (origin) => config.origins.includes(origin) || (!config.production && LOCAL.test(origin));
    httpServer = createServer(app);
    // Longer than any proxy keeps an idle connection. With Node's five seconds a proxy may send a request into one that is just closing.
    httpServer.keepAliveTimeout = 75_000;
    live = createLive({ httpServer, db, isAllowedOrigin, heartbeatMs: config.heartbeatMs });
    const command = commands({ db, live });
    mail = await createMailer(config.mail);
    if (config.production && !mail.real) console.warn(`No mail settings: messages go to ${mail.way}, and nobody gets them. Set SMTP_URL or RESEND_API_KEY.`);
    const deps = { db, live, config, command, mail };

    app.disable("x-powered-by");
    app.set("trust proxy", config.trustProxy);
    app.set("etag", false);
    app.use(helmet({ contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
    app.use((req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (req.method === "GET" || req.method === "HEAD") return next();
      if (!isAllowedOrigin(req.get("origin"))) throw new ApiError("BAD_ORIGIN");
      if (!/^application\/json\s*(;|$)/i.test(req.get("content-type") ?? "")) throw new ApiError("JSON_ONLY");
      next();
    });
    app.get("/api/health", async (req, res) => {
      await db.query("SELECT 1");
      res.json({ ok: true });
    });
    // The session is known before the body is read, so strangers can't make the server parse much.
    app.use("/api", async (req, res, next) => {
      req.session = await findSession(db, req.headers.cookie);
      next();
    });
    app.use("/api", (req, res, next) => express.json({ limit: req.session ? "512kb" : "10kb" })(req, res, next));
    app.use("/api", accountRoutes(deps), recoveryRoutes(deps), ownDataRoutes(deps), personalRoutes(deps), workspaceRoutes(deps), boardRoutes(deps));
    app.use((req, res, next) => next(new ApiError("ADDRESS_NOT_FOUND")));
    app.use((err, req, res, next) => {
      if (res.headersSent) return next(err);
      const { status, body } = toAnswer(err);
      res.status(status).json(body);
    });

    const sweep = () => cleanUp({ db, live }).catch((err) => console.error("Clean-up failed, trying again later:", err));
    await live.start();
    await sweep();
    timer = setInterval(sweep, 10 * 60_000);

    await new Promise((resolve, reject) => httpServer.once("error", reject).listen(config.port, resolve));
  } catch (err) {
    clearInterval(timer);
    await live?.close().catch(() => {});
    await db.close();
    throw err;
  }

  let closing;
  return {
    url: `http://localhost:${httpServer.address().port}`,
    app,
    db,
    cleanUp: () => cleanUp({ db, live }),
    /** Stops taking requests, lets the running ones finish for up to five seconds, then closes the database. */
    close: () => (closing ??= (async () => {
      clearInterval(timer);
      const force = setTimeout(() => httpServer.closeAllConnections(), 5000);
      // A connection stays open for reuse after its last answer; close it as soon as it is idle.
      const idle = setInterval(() => httpServer.closeIdleConnections(), 50);
      await live.close(); // resolves when every connection is gone
      clearInterval(idle);
      clearTimeout(force);
      await mail.close();
      await db.close();
    })()),
  };
}
