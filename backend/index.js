import { loadConfig } from "./src/config.js";
import { log } from "./src/log.js";
import { startServer } from "./src/server.js";

const LONGEST_STOP = 20_000;

process.on("unhandledRejection", (err) => log.error("Unhandled rejection", err));
// Nobody knows what state the process is in after this, so it ends and the host starts a new one.
process.on("uncaughtException", (err) => {
  log.error("Uncaught exception, stopping", err);
  process.exit(1);
});

try {
  const config = loadConfig();
  const server = await startServer(config);
  log.info(`Tickln API on ${server.url}`, { database: config.databaseUrl ? "PostgreSQL" : `PGlite in ${config.pgliteDir}` });

  let stopping = false;
  const stop = async (why) => {
    if (stopping) return process.exit(1); // asked twice: at once
    stopping = true;
    log.info("Stopping", { why });
    setTimeout(() => (log.error("Stopping takes too long, ending now"), process.exit(1)), config.drainMs + LONGEST_STOP).unref();
    try {
      await server.close();
      log.info("Stopped");
      process.exit(0);
    } catch (err) {
      log.error("Stopping failed", err);
      process.exit(1);
    }
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(signal));
  // Windows has no signals that a process could answer to. Process managers there send this message instead.
  process.on("message", (message) => message === "shutdown" && stop("shutdown message"));
} catch (err) {
  log.error(`Tickln API can't start: ${err.message}`, err);
  process.exit(1);
}
