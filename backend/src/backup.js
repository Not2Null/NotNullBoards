import { spawn } from "node:child_process";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

/**
 *   npm run backup [-- file]    writes the whole database into one file, with pg_dump
 *   npm run restore -- file     reads it into an empty database, with pg_restore
 * Both use DATABASE_URL_DIRECT or DATABASE_URL. PG_BIN says in which folder the two programs are, if they aren't on the path.
 */

// Their tables come back empty. Otherwise a session that was ended, or a link that was used, would work again after a restore.
const LEFT_OUT = ["sessions", "mail_links", "presence", "processes", "rate_limits"];
const OWN = "n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'";

/** What libpq reads from the environment. An argument with the password could be seen by everybody on the computer. */
export function libpqEnv(url) {
  // Node checks a certificate against the well-known authorities. pg_dump only does that when it is told to, and looks for a file otherwise.
  const { hostname, port, username, password, pathname, searchParams } = new URL(url);
  const param = (name) => searchParams.get(name) || undefined;
  const all = {
    PGHOST: hostname.replace(/^\[|\]$/g, "") || param("host"), PGPORT: port || param("port"),
    PGUSER: decodeURIComponent(username), PGPASSWORD: decodeURIComponent(password), PGDATABASE: decodeURIComponent(pathname.slice(1)),
    PGSSLMODE: param("sslmode") === "no-verify" ? "require" : param("sslmode"), PGSSLROOTCERT: param("sslrootcert") ?? (param("sslmode") === "verify-full" ? "system" : undefined), PGCHANNELBINDING: param("channel_binding"),
  };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value));
}

function run(program, args, env = {}) {
  const file = process.env.PG_BIN ? path.join(process.env.PG_BIN, program) : program;
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.once("error", (e) => reject(e.code === "ENOENT"
      ? new Error(`${program} wasn't found. Install the PostgreSQL client programs, or set PG_BIN to the folder they are in.`) : e));
    child.once("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${program} failed: ${err.trim() || `code ${code}`}`))));
  });
}

/** The main version of a program, for example 18. */
export const versionOf = async (program) => Number(/(\d+)(\.|devel|beta|rc|\s|$)/.exec((await run(program, ["--version"])).replace(/^.*?\)/, ""))?.[1]);

async function connected(url, work) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await client.connect();
  return work((sql, params) => client.query(sql, params)).finally(() => client.end());
}

/** Writes next to the final name first, so a backup that broke off never looks like a whole one. */
export async function backup(url, file) {
  const program = await versionOf("pg_dump");
  const server = await connected(url, async (q) => Math.floor((await q("SHOW server_version_num")).rows[0].server_version_num / 10_000));
  if (program < server) throw new Error(`pg_dump is version ${program} and the server ${server}. It has to be the same or newer.`);
  if (await stat(file).catch(() => null)) throw new Error(`${file} is there already.`);
  await mkdir(path.dirname(file), { recursive: true });
  const part = `${file}.part`;
  const mask = process.umask(0o077); // it holds everybody's work and addresses, so only this account may read it
  try {
    await run("pg_dump", ["--format=custom", "--no-password", ...LEFT_OUT.map((t) => `--exclude-table-data=tickln.${t}`), `--file=${part}`], libpqEnv(url));
    await run("pg_restore", ["--list", part]);
    await rename(part, file);
  } catch (err) {
    await rm(part, { force: true });
    throw err;
  } finally {
    process.umask(mask);
  }
  return (await stat(file)).size;
}

/** Everything or nothing, and only into an empty database: this command can't overwrite anybody's work. */
export async function restore(url, file) {
  await stat(file).catch(() => { throw new Error(`There is no file ${file}.`); });
  await connected(url, async (q) => {
    const { rows } = await q(`SELECT n.nspname || '.' || c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p') AND ${OWN} AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e') LIMIT 1`);
    if (rows.length) throw new Error(`The database isn't empty (it has ${rows[0].name}). Make a new one and restore into that.`);
  });
  const env = libpqEnv(url);
  await run("pg_restore", ["--single-transaction", "--exit-on-error", "--no-owner", "--no-privileges", "--no-comments", "--no-password", `--dbname=${env.PGDATABASE}`, file], env);
  return connected(url, async (q) => {
    if ((await q("SELECT to_regclass('tickln.boards') AS boards")).rows[0].boards) await startNewCount(q);
    await q("ANALYZE");
    return countRows(q);
  });
}

/**
 * A browser that was open knows events that the backup doesn't. New events would get the same numbers, and it would mix the two.
 * With a jump in the numbers every browser reads its boards afresh.
 */
export const startNewCount = (q) => q("UPDATE tickln.boards SET seq = seq + 1000000");

/** { "tickln.tasks": 12, … } */
export async function countRows(q) {
  const { rows } = await q(`SELECT n.nspname || '.' || c.relname AS name, format('%I.%I', n.nspname, c.relname) AS quoted
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'r' AND ${OWN} ORDER BY 1`);
  const counts = {};
  for (const { name, quoted } of rows) counts[name] = Number((await q(`SELECT count(*) AS n FROM ${quoted}`)).rows[0].n);
  return counts;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, name] = process.argv.slice(2);
  const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  try {
    if (!url) throw new Error("Set DATABASE_URL. Without PostgreSQL, stop the server and copy the folder backend/.data instead.");
    if (what === "restore" && !name) throw new Error("Say which file: npm run restore -- backups/tickln-….dump");
    const file = path.resolve(process.env.INIT_CWD ?? ".", name ?? `backups/tickln-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}Z.dump`);
    if (what === "restore") {
      const counts = await restore(url, file);
      console.log(Object.entries(counts).filter(([, n]) => n).map(([table, n]) => `${String(n).padStart(9)}  ${table}`).join("\n"));
      console.log("Restored. Everybody signs in again. Start the server; it runs the migrations that are newer than the backup.");
    } else {
      console.log(`${file} (${Math.ceil((await backup(url, file)) / 1024)} kB)`);
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
