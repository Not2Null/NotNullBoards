import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { log } from "./log.js";

const RETRY = new Set(["40001", "40P01"]); // serialization failure, deadlock

/**
 * One small interface over PostgreSQL and PGlite:
 *   query(sql, params) -> { rows }, exec(script), tx(async (q) => ...), snapshot(async (q) => ...), close()
 * Inside a transaction use only the `q` it hands you.
 */
export async function openDb({ databaseUrl, directUrl, pgliteDir }) {
  return databaseUrl ? openPostgres(databaseUrl, directUrl || databaseUrl) : openPglite(pgliteDir);
}

function withRetry(run) {
  return async (fn) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await run(fn);
      } catch (err) {
        if (!RETRY.has(err.code) || attempt === 4) throw err;
      }
    }
  };
}

const READ_ONLY = "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY";

async function openPostgres(connectionString, directUrl) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 10_000, query_timeout: 15_000 });
  // An idle connection can drop at any time. Without a listener that ends the process.
  pool.on("error", (err) => log.error("Database connection lost", err));

  const tx = withRetry(async (fn) => {
    const client = await pool.connect();
    let broken;
    const onError = (err) => (broken = err);
    client.on("error", onError);
    const q = (sql, params) => client.query(sql, params);
    q.exec = (sql) => client.query(sql);
    try {
      await client.query("BEGIN");
      const result = await fn(q);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch((e) => (broken = e));
      throw err;
    } finally {
      client.off("error", onError);
      client.release(broken); // a broken connection is thrown away, not reused
    }
  });
  return {
    kind: "postgres",
    directUrl,
    query: (sql, params) => pool.query(sql, params),
    tx,
    snapshot: (fn) => tx(async (q) => (await q(READ_ONLY), fn(q))),
    close: () => pool.end(),
  };
}

async function openPglite(dir) {
  const { PGlite } = await import("@electric-sql/pglite");
  const unlock = dir ? await lockDir(path.resolve(dir)) : async () => {};
  const db = await PGlite.create(dir ? path.resolve(dir) : undefined);
  const tx = withRetry((fn) =>
    db.transaction((t) => {
      const q = (sql, params) => t.query(sql, params);
      q.exec = (sql) => t.exec(sql);
      return fn(q);
    }),
  );
  return {
    kind: "pglite",
    query: (sql, params) => db.query(sql, params),
    tx,
    snapshot: (fn) => tx(async (q) => (await q(READ_ONLY), fn(q))),
    close: async () => {
      await db.close();
      await unlock();
    },
  };
}

/** Two processes on one PGlite folder would damage it, so the second one stops with a clear message. */
async function lockDir(dir) {
  await mkdir(path.dirname(dir), { recursive: true });
  const file = `${dir}.lock`;
  const owner = Number(await readFile(file, "utf8").catch(() => 0));
  if (owner && owner !== process.pid && isRunning(owner)) {
    throw new Error(`The local database ${dir} is in use by process ${owner}. Stop that server first.`);
  }
  await writeFile(file, String(process.pid));
  return () => rm(file, { force: true });
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}
