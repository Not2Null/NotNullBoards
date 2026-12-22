// Runs the browser tests, three at a time. Each one makes its own people and workspace, so they don't disturb each other.
// Usually started by `npm run test:browser` in the repository root, which also starts the app.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const all = ['journeys', 'collab', 'screens', 'recovery', 'phone-viewer', 'drag', 'long-lists', 'labels', 'conflict', 'unsaved', 'people', 'touch', 'smoke', 'security', 'blocked', 'arabic', 'first-minutes', 'invite', 'my-tasks', 'updates', 'coming-back', 'forgot', 'account', 'release', 'task', 'task-phone', 'task-comments', 'task-modes', 'board'];
// --part=1/3 takes every third file, so that several computers can share the suite.
const [, part, parts] = /^--part=(\d+)\/(\d+)$/.exec(process.argv[2] ?? '') ?? [];
if (parts && !(+part >= 1 && +part <= +parts)) throw new Error('--part=1/3 is the first of three parts.');
const files = parts ? all.filter((_, i) => i % +parts === +part - 1) : process.argv.length > 2 ? process.argv.slice(2) : all;
const waiting = [...files];
const failed = [];

async function lane() {
  for (let name = waiting.shift(); name; name = waiting.shift()) {
    const started = Date.now();
    let output = '';
    const child = spawn(process.execPath, [path.join(dir, `${name}.mjs`)], { timeout: 180_000 });
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    const code = await new Promise((resolve) => child.once('close', resolve));
    console.log(`\n== ${name}: ${code === 0 ? 'ok' : 'FAILED'} (${((Date.now() - started) / 1000).toFixed(0)}s)\n${output.trimEnd()}`);
    if (code !== 0) failed.push(name);
  }
}
await Promise.all([lane(), lane(), lane()]);
console.log(failed.length ? `\nFailed: ${failed.join(', ')}` : `\nAll ${files.length} browser tests passed.`);
process.exitCode = failed.length ? 1 : 0;
