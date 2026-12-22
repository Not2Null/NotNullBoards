import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { getTask, toList } from "./board-data.js";
import { announce } from "./bus.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";
import { addEvent, messagesOf } from "./work.js";

const DIR = new URL("../migrations/", import.meta.url);

/** Runs every numbered SQL file that has not run yet, in order, each in its own transaction. */
export async function migrate(db) {
  const files = (await readdir(DIR)).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
  const ran = [];
  for (const file of files) {
    const sql = await readFile(new URL(file, DIR), "utf8");
    await db.patient(async (q) => {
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

/** Copies old people and tickets that were added since the last copy, with events, so that open boards catch up. */
export async function copyOldData(db) {
  await db.patient(async (q) => {
    await q("SELECT pg_advisory_xact_lock(743215)");
    const known = await q("SELECT new_id FROM tickln.legacy_copies WHERE kind = 'board'");
    const { rows } = await q("SELECT * FROM tickln.copy_old_data()");
    // The boards that this copy made. On older ones people may have chosen another list for finished work, or none.
    await q(
      `UPDATE tickln.lists SET finished = true WHERE name = 'Done' AND board_id IN (
         SELECT new_id FROM tickln.legacy_copies WHERE kind = 'board' AND new_id NOT IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid))`,
      [JSON.stringify(known.rows.map((r) => r.new_id))]);
    for (const { made, made_id: id } of rows) {
      const task = await getTask(q, id);
      // A list is only made for a ticket, so its first task says who owns it.
      const list = !task && (await q("SELECT l.*, (SELECT t.created_by FROM tickln.tasks t WHERE t.list_id = l.id LIMIT 1) AS owner FROM tickln.lists l WHERE l.id = $1", [id])).rows[0];
      const w = { q, mutationId: null, user: { id: list ? list.owner : task.createdBy }, firstSeq: new Map() };
      await addEvent(w, list ? list.board_id : task.boardId, made, list ? { list: toList(list) } : { task });
      await announce(db, q, null, messagesOf(w)); // servers that are running show it at once
    }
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
