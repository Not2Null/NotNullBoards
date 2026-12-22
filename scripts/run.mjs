// Starts the API and the web app together. No extra packages needed.
//   node scripts/run.mjs dev       API on 4000 and web on 3000, restarting on changes
//   node scripts/run.mjs browser   builds the web app, starts both on their own ports with an empty database, runs the browser tests
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [backend, frontend] = [join(root, 'backend'), join(root, 'frontend')];
const next = join(frontend, 'node_modules', 'next', 'dist', 'bin', 'next');
const running = new Set();

function start(name, cwd, args, env = {}, quiet = false) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: quiet ? ['ignore', 'ignore', 'inherit'] : 'inherit' });
  running.add(child);
  const ended = new Promise((resolve) => child.once('exit', (code) => (running.delete(child), resolve(code ?? 1))));
  return { name, child, ended };
}
const stopAll = () => running.forEach((child) => child.kill());
process.once('SIGINT', stopAll);
process.once('SIGTERM', stopAll);

async function answers(url, server) {
  let gone = false;
  server.ended.then(() => (gone = true));
  for (let i = 0; i < 240 && !gone; i += 1) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${server.name} didn't start at ${url}`);
}

if (process.argv[2] === 'browser') {
  const [api, web] = ['http://localhost:4100', 'http://localhost:3100'];
  const data = await mkdtemp(join(tmpdir(), 'tickln-browser-'));
  const env = { TICKLN_API_ORIGIN: api, TICKLN_DIST: '.next-test' };
  let code = 1;
  let servers = [];
  try {
    const apiServer = start('API', backend, ['index.js'], { PORT: '4100', PGLITE_DIR: join(data, 'db'), DATABASE_URL: '' }, true);
    servers = [apiServer];
    const built = await start('Build', frontend, [next, 'build'], env, true).ended;
    if (built !== 0) throw new Error('The web app did not build.');
    const webServer = start('Web', frontend, [next, 'start', '--port', '3100'], env, true);
    servers.push(webServer);
    await Promise.all([answers(`${api}/api/health`, apiServer), answers(`${web}/api/health`, webServer)]);
    code = await start('Tests', frontend, ['tests/e2e/run-all.mjs', ...process.argv.slice(3)], { TICKLN_WEB: web }).ended;
  } catch (err) {
    console.error(err.message);
  }
  stopAll();
  await Promise.all(servers.map((s) => s.ended));
  await rm(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
  process.exitCode = code;
} else {
  const both = [start('API', backend, ['--watch', '--env-file-if-exists=.env', 'index.js']), start('Web', frontend, [next, 'dev', '--port', '3000'])];
  process.exitCode = await Promise.race(both.map((s) => s.ended));
  stopAll();
}
