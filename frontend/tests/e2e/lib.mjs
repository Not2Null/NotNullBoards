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
export async function openPage(pw, { viewport = { width: 1280, height: 860 }, colorScheme = 'light', touch = false, ctx } = {}) {
  const browser = ctx?.browser ?? (await pw.chromium.launch({ channel: 'chrome' }));
  const context = await browser.newContext({ viewport, colorScheme, baseURL: BASE, hasTouch: touch, isMobile: touch });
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

/** Registers a new person on the open page and waits for the app. Returns the email used. */
export async function registerNew(page, name, tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`) {
  const email = `qa-${tag}@example.com`;
  await page.goto(BASE + '/register');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse 42');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/\/start|\/w\/|\/invite\//, { timeout: 15000 });
  return email;
}

/** On the start page: creates a workspace and a board, and waits until the board is live. */
export async function makeBoard(page, workspaceName, boardName) {
  await page.waitForURL(/\/start|\/w\//, { timeout: 15000 });
  if (page.url().includes('/start')) {
    await page.getByLabel('Workspace name').fill(workspaceName);
    await page.getByRole('button', { name: 'Create workspace' }).click();
  }
  await page.waitForURL(/\/w\/[^/]+/, { timeout: 15000 });
  await page.getByLabel('Board name').locator('visible=true').waitFor({ timeout: 15000 });
  await page.getByLabel('Board name').locator('visible=true').fill(boardName);
  await page.getByRole('button', { name: 'Create board' }).locator('visible=true').click();
  await page.waitForURL(/\/b\/[^/]+/, { timeout: 15000 });
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
}

/** Adds a list through the New list dialog. */
export async function addList(page, name) {
  await page.getByRole('button', { name: 'Add list' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New list' });
  await dialog.getByLabel('List name').fill(name);
  await dialog.getByRole('button', { name: 'Add list' }).click();
  await page.getByText(name, { exact: true }).first().waitFor({ timeout: 10000 });
}

/** Quick-adds a task to the named list. */
export async function addTask(page, listName, title) {
  const input = page.getByLabel(`Add a task to ${listName}`);
  await input.fill(title);
  await input.press('Enter');
  // Wait for the server's number: an optimistic slip has none yet, and reloading before the save lands would lose it.
  await page.getByRole('button', { name: new RegExp(`^Task \\d+: ${title}$`) }).waitFor({ timeout: 10000 });
}
