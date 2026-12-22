import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";

const DIR = new URL("../migrations/", import.meta.url);

/** Runs every numbered SQL file that has not run yet, in order, each in its own transaction. */
export async function migrate(db) {
  const files = (await readdir(DIR)).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  const ran = [];
  for (const file of files) {
    const sql = await readFile(new URL(file, DIR), "utf8");
    await db.tx(async (q) => {
      await q("SELECT pg_advisory_xact_lock(743215)"); // two servers starting together take turns
      await q.exec("CREATE SCHEMA IF NOT EXISTS tickln");
      await q.exec("CREATE TABLE IF NOT EXISTS tickln.migrations (name text PRIMARY KEY, ran_at timestamptz NOT NULL DEFAULT now())");
      const { rows } = await q("SELECT 1 FROM tickln.migrations WHERE name = $1", [file]);
      if (rows.length) return;
      await q.exec(sql);
      await q("INSERT INTO tickln.migrations (name) VALUES ($1)", [file]);
      ran.push(file);
    });
  }
  return ran;
}

/** Copies old people and tickets that were added since the last copy. */
export async function copyOldData(db) {
  await db.tx(async (q) => {
    await q("SELECT pg_advisory_xact_lock(743215)");
    await q("SELECT tickln.copy_old_data()");
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await openDb(loadConfig());
  try {
    const ran = await migrate(db);
    await copyOldData(db);
    console.log(ran.length ? `Ran ${ran.join(", ")}.` : "Nothing to run, the database is up to date.");
  } finally {
    await db.close();
  }
}
