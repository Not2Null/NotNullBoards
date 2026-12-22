// Runs the whole suite against a real PostgreSQL that is downloaded by npm and lives in a temporary folder.
import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import EmbeddedPostgres from "embedded-postgres";

const port = await new Promise((resolve) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const dir = await mkdtemp(path.join(tmpdir(), "tickln-pg-"));
const cluster = new EmbeddedPostgres({
  databaseDir: path.join(dir, "data"), user: "tickln", password: "tickln", port, persistent: false,
  initdbFlags: ["--encoding=UTF8", "--locale=C"], postgresFlags: ["-c", "max_connections=200", "-c", "listen_addresses=127.0.0.1"], onLog: () => {},
});
let code = 1;
try {
  await cluster.initialise();
  await cluster.start();
  const client = cluster.getPgClient();
  await client.connect();
  console.log((await client.query("SELECT version()")).rows[0].version);
  await client.end();
  const files = process.argv.slice(2);
  // With --run the file is started as it is, for example the load measurement.
  const args = files[0] === "--run" ? files.slice(1) : ["--test", "--test-timeout=60000", ...(files.length ? files : ["test/*.test.js"])];
  code = await new Promise((resolve) => {
    spawn(process.execPath, args, {
      cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit",
      env: { ...process.env, DATABASE_URL_TEST: `postgres://tickln:tickln@127.0.0.1:${port}/postgres` },
    }).on("exit", resolve);
  });
} finally {
  // An orderly stop. The package itself kills the server on Windows, which can leave a child process behind.
  const { pg_ctl } = await import(`@embedded-postgres/${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`);
  await promisify(execFile)(pg_ctl, ["stop", "-D", path.join(dir, "data"), "-m", "fast", "-w", "-t", "20"])
    .catch((err) => console.error("Stopping PostgreSQL failed:", err.message));
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
process.exit(code ?? 1);
