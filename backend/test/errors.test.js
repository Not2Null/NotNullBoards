import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PROBLEMS, REASONS } from "../src/errors.js";
import { addTask, Client, person, team, testServer } from "./helpers.js";

let server;
before(async () => (server = await testServer()));
after(() => server?.close());

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("every reason, problem and kind of history is described for translators", async () => {
  const docs = await read("../../docs/API.md");
  for (const name of [...Object.keys(REASONS), ...Object.keys(PROBLEMS)]) assert.ok(docs.includes(`\`${name}\``), `${name} is missing in docs/API.md`);

  const files = (await readdir(new URL("../src", import.meta.url), { recursive: true })).filter((f) => f.endsWith(".js"));
  const source = (await Promise.all(files.map((f) => read(`../src/${f.replaceAll("\\", "/")}`)))).join("\n");
  for (const [, reason] of source.matchAll(/new ApiError\("(\w+)"/g)) assert.ok(REASONS[reason], reason);
  for (const [, code] of source.matchAll(/new Problem\("(\w+)"/g)) assert.ok(PROBLEMS[code], code);
});

test("an error carries a reason, a problem for each field and the values of the sentence", async () => {
  const t = await team(server);
  const error = async (client, ...args) => (await client.send(...args)).body.error;
  const task = await addTask(t.member, t.list.id, "T");

  assert.deepEqual(await error(t.viewer, "POST", `/lists/${t.list.id}/tasks`, { title: "x" }), {
    code: "FORBIDDEN", message: "Viewers can look at this board but not change it.", reason: "VIEWER_READ_ONLY", values: {} });
  assert.deepEqual(await error(t.member, "GET", "/tasks/none"), {
    code: "NOT_FOUND", message: "This task doesn't exist, or you can't open it.", reason: "TASK_NOT_FOUND", values: {} });
  assert.deepEqual(await error(t.member, "PATCH", `/tasks/${task.id}`, { version: 1, title: "x".repeat(256), priority: "huge" }), {
    code: "VALIDATION", message: "Title can have at most 255 characters.", reason: "VALIDATION", values: {},
    fields: { title: "Title can have at most 255 characters.", priority: "Priority must be one of: none, low, medium, high, urgent." },
    problems: {
      title: { code: "TOO_LONG", values: { max: 255 } },
      priority: { code: "NOT_ALLOWED", values: { allowed: ["none", "low", "medium", "high", "urgent"] } },
    } });
  const checklist = [{ id: "a", text: "x", done: true }, { id: "b", text: " ", done: true }];
  assert.deepEqual((await error(t.member, "PATCH", `/tasks/${task.id}`, { version: 1, checklist })).problems, { checklist: { code: "EMPTY", values: { item: 1 } } });

  const taken = await error(new Client(server), "POST", "/auth/register", { name: "A", email: t.owner.user.email, password: "surely long enough" });
  assert.deepEqual(taken, { code: "EMAIL_TAKEN", message: "This email already has an account. Sign in instead.", reason: "EMAIL_TAKEN", values: {},
    fields: { email: "This email already has an account." }, problems: { email: { code: "EMAIL_TAKEN", values: {} } } });

  await server.sql("INSERT INTO tickln.labels (workspace_id, name, color) SELECT $1, 'L' || n, 'red' FROM generate_series(1, 100) n", [t.workspace.id]);
  assert.deepEqual(await error(t.owner, "POST", `/workspaces/${t.workspace.id}/labels`, { name: "One more", color: "red" }), {
    code: "LIMIT_REACHED", message: "You can have at most 100 labels in a workspace.", reason: "LIMIT_LABELS", values: { max: 100 } });
});

test("too many tries say how long to wait", async (ctx) => {
  const strict = await testServer({ limits: { login: 1, address: 9, register: 9, demo: 9 } });
  ctx.after(() => strict.close());
  const p = await person(strict);
  const login = () => p.send("POST", "/auth/login", { email: p.user.email, password: "wrong" });
  await login();
  const { body: { error } } = await login();
  assert.equal(error.reason, "TOO_MANY_TRIES");
  assert.ok(error.values.seconds > 0 && error.values.seconds <= 15 * 60, `${error.values.seconds}`);
});
