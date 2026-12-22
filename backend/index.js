import { loadConfig } from "./src/config.js";
import { startServer } from "./src/server.js";

process.on("unhandledRejection", (err) => console.error("Unhandled rejection:", err));

try {
  const config = loadConfig();
  const server = await startServer(config);
  console.log(`Tickln API on ${server.url} (${config.databaseUrl ? "PostgreSQL" : `PGlite in ${config.pgliteDir}`})`);

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => {
      console.log("Stopping...");
      try {
        await server.close();
        process.exit(0);
      } catch (err) {
        console.error("Stopping failed:", err);
        process.exit(1);
      }
    });
  }
} catch (err) {
  console.error(`Tickln API can't start: ${err.message}`);
  process.exit(1);
}
