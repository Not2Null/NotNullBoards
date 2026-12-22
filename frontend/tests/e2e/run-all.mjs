// Runs every browser test in turn against the running app (npm run dev) and the real API on port 4000.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = ['smoke', 'journeys', 'collab', 'drag', 'screens', 'phone-viewer', 'labels', 'conflict'];
const failed = [];
for (const name of files) {
  const started = Date.now();
  const run = spawnSync(process.execPath, [path.join(dir, `${name}.mjs`)], { stdio: 'inherit', timeout: 300_000 });
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  console.log(`\n== ${name}: ${run.status === 0 ? 'ok' : 'FAILED'} (${seconds}s)\n`);
  if (run.status !== 0) failed.push(name);
}
console.log(failed.length ? `Failed: ${failed.join(', ')}` : `All ${files.length} browser tests passed.`);
process.exitCode = failed.length ? 1 : 0;
