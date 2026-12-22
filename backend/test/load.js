// How long a change takes to reach the others: 200 people on 20 boards, two API processes on one PostgreSQL.
//   npm run test:load --prefix backend
// Not part of the tests, because the answer depends on the computer. It takes about a minute.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { io as connect } from "socket.io-client";
import { addTask, Client, freshDatabase, ORIGIN, person, until } from "./helpers.js";

const [BOARDS, PEOPLE, TASKS] = [20, 10, 30];
// Each person changes something every five seconds, then every two. A busy team does far less.
const PARTS = [{ perSecond: 40, seconds: 20 }, { perSecond: 100, seconds: 10 }];

const database = await freshDatabase();
if (!database.config.databaseUrl) throw new Error("Start it with npm run test:load, which brings a PostgreSQL.");
const processes = [];
async function startProcess(port) {
  const child = spawn(process.execPath, ["index.js"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: ["ignore", "ignore", "inherit", "ipc"],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: String(port), DATABASE_URL: database.config.databaseUrl },
  });
  const p = { child, url: `http://127.0.0.1:${port}` };
  processes.push(p);
  await until(() => fetch(`${p.url}/api/health/ready`).then((r) => r.ok, () => false), "a process to answer");
}
const at = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? NaN;
const line = (numbers) => {
  const s = numbers.sort((a, b) => a - b);
  return `p50 ${at(s, 0.5).toFixed(1)}  p95 ${at(s, 0.95).toFixed(1)}  p99 ${at(s, 0.99).toFixed(1)}  slowest ${s.at(-1)?.toFixed(0)} ms`;
};

const sockets = [];
try {
  const first = Number(process.env.LOAD_PORT) || 4600;
  await startProcess(first); // the first one alone makes the tables
  await startProcess(first + 1);

  const sent = new Map(); // mutation id -> when it was sent, and by whom
  let arrivals = [];
  const boards = await Promise.all(Array.from({ length: BOARDS }, async () => {
    const owner = await person(processes[0], "Owner");
    const { workspace } = await owner.ok("POST", "/workspaces", { name: "Team" });
    const { board } = await owner.ok("POST", `/workspaces/${workspace.id}/boards`, { name: "Board" });
    const lists = [];
    for (const name of ["To do", "Doing", "Done"]) lists.push((await owner.ok("POST", `/boards/${board.id}/lists`, { name })).list.id);
    const tasks = [];
    for (let i = 0; i < TASKS; i++) tasks.push(await addTask(owner, lists[i % 3], `Task ${i}`));
    const known = new Map(tasks.map((task) => [task.id, task]));
    const people = [owner];
    for (let i = 1; i < PEOPLE; i++) {
      const member = await person(processes[0], "Member");
      const { invite } = await owner.ok("POST", `/workspaces/${workspace.id}/invites`, { role: "member" });
      await member.ok("POST", "/invites/join", { token: invite.token });
      people.push(member);
    }
    // Half of each team is on the other process.
    await Promise.all(people.map(async (p, i) => {
      p.url = processes[i % 2].url;
      const socket = connect(p.url, { extraHeaders: { Cookie: p.cookie, Origin: ORIGIN }, transports: ["websocket"], forceNew: true });
      sockets.push(socket);
      socket.on("event", (e) => {
        if (e.task) Object.assign(known.get(e.task.id) ?? {}, { version: e.task.version });
        const change = sent.get(e.mutationId);
        if (change && change.by !== p) arrivals.push(performance.now() - change.when);
      });
      await new Promise((resolve, reject) => socket.once("connect", () => socket.emitWithAck("board:join", { boardId: board.id }).then(resolve, reject)));
    }));
    return { lists, tasks, people };
  }));

  const any = (list) => list[Math.floor(Math.random() * list.length)];
  console.log(`${BOARDS * PEOPLE} people on ${BOARDS} boards, ${processes.length} API processes, ${cpus()[0].model.trim()}, ${cpus().length} threads`);
  for (const { perSecond, seconds } of PARTS) {
    arrivals = [];
    const answers = [], running = [];
    let failed = 0, conflicts = 0; // two people renamed the same task at the same moment: the second is asked, as it should be
    const [began, count] = [performance.now(), perSecond * seconds];
    for (let i = 0; i < count; i++) {
      const wait = began + (i * 1000) / perSecond - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const { lists, tasks, people } = any(boards);
      const [by, id, task, kind] = [any(people), randomUUID(), any(tasks), Math.random()];
      const when = performance.now();
      sent.set(id, { by, when });
      const headers = { "X-Mutation-Id": id };
      running.push((kind < 0.7 ? by.send("POST", `/tasks/${task.id}/move`, { listId: any(lists), afterId: null }, headers)
        : kind < 0.9 ? by.send("PATCH", `/tasks/${task.id}`, { version: task.version, title: `Task ${i}` }, headers)
        : by.send("POST", `/tasks/${task.id}/comments`, { body: `Comment ${i}` }, headers))
        .then((r) => (r.status < 300 ? answers.push(performance.now() - when) : r.status === 409 ? conflicts++ : failed++), () => failed++));
    }
    await Promise.all(running);
    await new Promise((r) => setTimeout(r, 1000));
    console.log(`\n${perSecond} changes a second for ${seconds} seconds: ${answers.length} done, ${conflicts} conflicts, ${failed} failed`);
    console.log(`  until the answer            ${line(answers)}`);
    console.log(`  until each other connection ${line(arrivals)}  (${arrivals.length})`);
  }
} finally {
  sockets.forEach((s) => s.close());
  await Promise.all(processes.map(({ child }) => new Promise((resolve) => (child.once("exit", resolve), child.send("shutdown")))));
  await database.drop();
}
