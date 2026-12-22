// Shared helpers for the browser tests. Run with: node tests/e2e/<file>.mjs
// They use the Chrome that is installed on the computer.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const BASE = process.env.TICKLN_WEB ?? 'http://localhost:3000';
export const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), process.env.TICKLN_SHOTS ?? 'screenshots');
mkdirSync(SHOTS, { recursive: true });

export async function playwright() {
  return import('playwright-core');
}

/** What the browser refused because of the Content Security Policy, on any page of a test. No test may filter these out. */
const violations = [];

/** Launches Chrome, returns { browser, context, page, problems } where problems collects console errors and failed API calls. */
export async function openPage(pw, { viewport = { width: 1280, height: 860 }, colorScheme = 'light', touch = false, locale = 'en-US', timezoneId, ctx } = {}) {
  const browser = ctx?.browser ?? (await pw.chromium.launch({ channel: 'chrome' }));
  // English unless a test chooses otherwise, whatever this computer is set to.
  const context = await browser.newContext({ viewport, colorScheme, baseURL: BASE, hasTouch: touch, isMobile: touch, locale, ...(timezoneId ? { timezoneId } : {}) });
  context.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(`policy: ${m.text().slice(0, 300)}`);
  });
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

const began = Date.now(); // seconds since start, to see what is slow
export function check(results, label, ok, detail = '') {
  results.push({ label, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${((Date.now() - began) / 1000).toFixed(1).padStart(5)}s  ${label}${detail ? `  (${detail})` : ''}`);
}

export function report(results, found) {
  const problems = [...found, ...violations];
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

/** Calls the API with the session of the page that is open, for setting things up without clicking. */
export async function call(page, method, path, body) {
  return page.evaluate(
    async ([m, p, b]) => {
      const r = await fetch(`/api${p}`, { method: m, headers: m === 'GET' ? {} : { 'Content-Type': 'application/json' }, body: m === 'GET' ? undefined : JSON.stringify(b ?? {}) });
      const text = await r.text();
      if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${text.slice(0, 200)}`);
      return text ? JSON.parse(text) : null;
    },
    [method, path, body],
  );
}

let made = 0;
/** Registers a new person on the page and gives them a workspace, a board and a list with tasks. Opens nothing. */
export async function makeAll(page, titles = ['Water the plants']) {
  const n = ++made; // before anything that waits, so that people made at the same time are numbered in the order of the calls
  await page.goto('/sign-in');
  const email = `qa-${process.pid}-${Date.now().toString(36)}-${n}@example.com`;
  await call(page, 'POST', '/auth/register', { name: `Person ${n}`, email, password: 'correct horse 42' });
  const ws = (await call(page, 'POST', '/workspaces', { name: `Workspace ${n}` })).workspace.id;
  const board = (await call(page, 'POST', `/workspaces/${ws}/boards`, { name: 'Private board' })).board.id;
  const list = (await call(page, 'POST', `/boards/${board}/lists`, { name: 'To do' })).list.id;
  const tasks = [];
  for (const title of titles) tasks.push((await call(page, 'POST', `/lists/${list}/tasks`, { title })).task.id);
  return { email, ws, board, list, tasks, url: `/w/${ws}/b/${board}` };
}

/** Lets a test stop board events from reaching the page. Call it before the page opens. */
export async function holdEvents(page) {
  const hold = { on: false };
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (!(hold.on && String(m).startsWith('42["event"'))) ws.send(m);
    });
  });
  return hold;
}

/** On the start page or a team without boards: creates the team and a board without lists, and waits until it is live. */
export async function makeBoard(page, workspaceName, boardName) {
  await page.waitForURL(/\/start|\/w\//, { timeout: 15000 });
  const board = page.getByLabel('Board name').locator('visible=true');
  await board.waitFor({ timeout: 15000 });
  if (page.url().includes('/start')) await page.getByLabel('Team name').fill(workspaceName);
  // The starter lists are left out, so that each test makes the lists it needs.
  for (const box of await page.getByRole('checkbox', { name: /^Include / }).locator('visible=true').all()) await box.uncheck();
  await board.fill(boardName);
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
