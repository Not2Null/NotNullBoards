// Shared helpers for the browser tests. Run with: node tests/e2e/<file>.mjs
// Playwright is loaded from the local runtime install by file URL, as the project's test setup expects.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const PLAYWRIGHT = 'file:///C:/Users/rashe/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';

export const BASE = process.env.TICKLN_WEB ?? 'http://localhost:3000';
export const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots');
mkdirSync(SHOTS, { recursive: true });

export async function playwright() {
  return import(PLAYWRIGHT);
}

/** Launches Chrome, returns { browser, context, page, problems } where problems collects console errors and failed API calls. */
export async function openPage(pw, { viewport = { width: 1280, height: 860 }, colorScheme = 'light', ctx } = {}) {
  const browser = ctx?.browser ?? (await pw.chromium.launch({ channel: 'chrome' }));
  const context = await browser.newContext({ viewport, colorScheme, baseURL: BASE });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    // 401 is expected for an anonymous session check; anything else in the 4xx or 5xx range is a problem.
    const status = r.status();
    if (status >= 500 || (status >= 400 && status !== 401)) problems.push(`${status} ${r.request().method()} ${r.url()}`);
  });
  return { browser, context, page, problems };
}

export async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

export function check(results, label, ok, detail = '') {
  results.push({ label, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
}

export function report(results, problems) {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (problems.length) console.log(`Browser problems:\n  ${[...new Set(problems)].join('\n  ')}`);
  process.exitCode = failed.length || problems.length ? 1 : 0;
}
