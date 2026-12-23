// Shared helpers for the browser tests. Run with: node tests/e2e/<file>.mjs
// They use the Chrome that is installed on the computer. TICKLN_BROWSER=firefox or webkit takes Playwright's own build of that
// engine instead; TICKLN_PLAYWRIGHT names the index.mjs of another Playwright, whose builds are already on the computer.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const BASE = process.env.TICKLN_WEB ?? 'http://localhost:3000';
export const ENGINE = process.env.TICKLN_BROWSER || 'chrome';
if (!['chrome', 'firefox', 'webkit'].includes(ENGINE)) throw new Error('TICKLN_BROWSER is chrome, firefox or webkit.');
export const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), process.env.TICKLN_SHOTS ?? 'screenshots', ENGINE === 'chrome' ? '' : ENGINE);
mkdirSync(SHOTS, { recursive: true });

export async function playwright() {
  const elsewhere = process.env.TICKLN_PLAYWRIGHT;
  return import(elsewhere ? pathToFileURL(elsewhere).href : 'playwright-core');
}

export async function launch(pw) {
  if (ENGINE === 'chrome') return pw.chromium.launch({ channel: 'chrome' });
  const browser = await pw[ENGINE].launch();
  if (ENGINE === 'firefox') chooseColours(browser);
  return browser;
}

// Playwright's Firefox shows a page light whatever scheme its context asks for, and drops a scheme set before the first
// page has loaded. So the scheme is set, by changing it away and back, each time a test has opened an address.
function chooseColours(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options = {}) => {
    const context = await newContext(options);
    const { colorScheme } = options;
    if (colorScheme) {
      const newPage = context.newPage.bind(context);
      context.newPage = async () => {
        const page = await newPage();
        const goto = page.goto.bind(page);
        page.goto = async (...to) => {
          const response = await goto(...to);
          await page.emulateMedia({ colorScheme: colorScheme === 'dark' ? 'light' : 'dark' });
          await page.emulateMedia({ colorScheme });
          return response;
        };
        return page;
      };
    }
    return context;
  };
}

/** What the browser refused because of the Content Security Policy, on any page of a test. No test may filter these out. */
const violations = [];

// To take a picture in WebKit, Playwright adds an empty style to the page itself (“body {}”, to settle animations), and the
// policy rightly refuses it. Only that message is passed over, once for each picture and only while it is being taken: a
// second refusal of a style in the same moment would still fail the test.
const OWN_STYLE = /^Refused to apply a stylesheet because .* style-src directive of the Content Security Policy/;
const owed = new WeakMap(); // page -> refusals that its pictures will cause
const passed = new WeakSet();
function byThePicture(message) {
  if (ENGINE !== 'webkit') return false;
  if (passed.has(message)) return true;
  const page = message.page();
  if (!page || !owed.get(page) || !OWN_STYLE.test(message.text())) return false;
  owed.set(page, owed.get(page) - 1);
  passed.add(message);
  return true;
}
function expectOwnStyle(page) {
  const take = page.screenshot.bind(page);
  page.screenshot = async (options) => {
    owed.set(page, (owed.get(page) ?? 0) + 1);
    try {
      return await take(options);
    } finally {
      await page.waitForTimeout(100).catch(() => {}); // for the message to arrive
      owed.set(page, 0);
    }
  };
}

/** Notes what a context's pages say about the policy. Chrome and WebKit write its name with spaces, Firefox with hyphens. */
export function watchPolicy(context) {
  if (ENGINE === 'webkit') context.on('page', expectOwnStyle);
  context.on('console', (m) => {
    if (/Content[- ]Security[- ]Policy/i.test(m.text()) && !byThePicture(m)) violations.push(`policy: ${m.text().slice(0, 300)}`);
  });
}

// When a page is left while it is still fetching (the pages behind its links, fetched ahead, or the API), WebKit reports the
// requests it cut off or refused to start as errors of the page. Only that is passed over: WebKit, this site's API or such a
// fetch, those words. A server that answers with an error is noted by its status, and a refusal by the policy by its own words.
let cutOff = 0;
function fetchedAhead(error) {
  if (ENGINE !== 'webkit' || !/^Fetch API cannot load https?$/.test(error.name)) return false;
  const host = `/${new URL(BASE).host}/`;
  if (!error.message.startsWith(host) || !/^(api\/\S*|\S*[?&]_rsc=[\w-]+) due to access control checks\.$/.test(error.message.slice(host.length))) return false;
  cutOff += 1;
  return true;
}

/** Launches the chosen browser, returns { browser, context, page, problems } where problems collects console errors and failed API calls. */
export async function openPage(pw, { viewport = { width: 1280, height: 860 }, colorScheme = 'light', touch = false, locale = 'en-US', timezoneId, ctx } = {}) {
  const browser = ctx?.browser ?? (await launch(pw));
  // English unless a test chooses otherwise, whatever this computer is set to.
  const context = await browser.newContext({ viewport, colorScheme, baseURL: BASE, hasTouch: touch, isMobile: touch, locale, ...(timezoneId ? { timezoneId } : {}) });
  watchPolicy(context);
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text()) && !byThePicture(m)) problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => fetchedAhead(e) || problems.push(`pageerror: ${e.message}`));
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

/** A check this engine can't make. It is printed with the reason and never counted as passed. */
export function skip(results, label, reason) {
  results.push({ label, skipped: true, ok: true });
  console.log(`SKIP         ${label}  (${ENGINE}: ${reason})`);
}

/**
 * What the page last put on the clipboard. Chrome and Firefox are asked for the clipboard itself. Playwright's WebKit on
 * Windows lets nobody read it, not even by pasting, so there the text the page handed to the clipboard is noted on the way.
 * Call before the page is opened, and call what comes back after the copying.
 */
export async function watchClipboard(context, page) {
  if (ENGINE === 'chrome') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  if (ENGINE !== 'webkit') return () => page.evaluate(() => navigator.clipboard.readText());
  console.log('NOTE         webkit: the clipboard can’t be read back, so the check is what the page wrote to it');
  await context.addInitScript(() => {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = (text) => write(text).then(() => sessionStorage.setItem('test-copied', text));
  });
  return () => page.evaluate(() => sessionStorage.getItem('test-copied'));
}

export function report(results, found) {
  const problems = [...found, ...violations];
  const failed = results.filter((r) => !r.ok);
  const skipped = results.filter((r) => r.skipped).length;
  const made = results.length - skipped;
  console.log(`\n${made - failed.length}/${made} checks passed${skipped ? `, ${skipped} skipped in ${ENGINE}` : ''}`);
  if (cutOff) console.log(`NOTE         webkit: passed over ${cutOff} requests that leaving the page cut off`);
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
  await page.waitForURL(/\/start|\/w\/|\/invite#/, { timeout: 15000 });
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

/**
 * The answer to the next change whose address holds this text. Ask before making the change and wait for it before a reload:
 * the page shows a change at once, and a reload stops a request that is still on its way.
 */
export const saved = (page, part) => page.waitForResponse((r) => r.request().method() !== 'GET' && new URL(r.url()).pathname.includes(part));

/** Adds a list through the New list dialog. */
export async function addList(page, name) {
  await page.getByRole('button', { name: 'Add list' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New list' });
  await dialog.getByLabel('List name').fill(name);
  await dialog.getByRole('button', { name: 'Add list' }).click();
  await dialog.waitFor({ state: 'hidden' }); // live updates can bring the list a moment before the dialog closes, and it still takes the typing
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
