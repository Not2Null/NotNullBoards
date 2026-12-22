// Makes the pictures and the two-person recording from the running app, with the made-up people of the demo.
// Not part of the test run. From the repository root: node scripts/run.mjs browser pictures
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { playwright, BASE, SHOTS } from './lib.mjs';

const out = path.join(SHOTS, 'pictures');
mkdirSync(out, { recursive: true });
const pw = await playwright();
const browser = await pw.chromium.launch({ channel: 'chrome' });
const card = (page, title) => page.getByRole('button', { name: new RegExp(`^Task \\d+: ${title}`) });
const live = (page) => page.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (page, method, url, body = {}) =>
  page.evaluate(async ([m, u, b]) => (await fetch(`/api${u}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json(), [method, url, body]);

async function demo(options) {
  const context = await browser.newContext({ baseURL: BASE, ...options });
  const page = await context.newPage();
  await page.goto(BASE);
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await page.waitForURL(/\/b\//);
  await live(page);
  return { context, page };
}

async function still(name, options, prepare = async () => {}) {
  const { context, page } = await demo({ deviceScaleFactor: 2, ...options });
  await prepare(page);
  await pause(500);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  await context.close();
}

const wide = { viewport: { width: 1440, height: 860 } };
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const openFlicker = async (page) => {
  await card(page, 'Fix the flicker').click();
  await page.getByText('If tonight looks good').waitFor();
};
await Promise.all([
  still('board', wide),
  still('board-dark', { ...wide, colorScheme: 'dark' }),
  still('task', wide, openFlicker),
  still('list', wide, async (page) => {
    await page.getByRole('navigation', { name: 'Board views' }).getByRole('link', { name: 'List' }).click();
    await page.getByRole('table').waitFor();
  }),
]);
await Promise.all([
  still('phone', phone),
  still('phone-task', phone, openFlicker),
]);

// Two people, recorded separately and side by side afterwards. A drawn pointer, because recordings have none.
const pointer = () => {
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.style.cssText = 'position:fixed;left:0;top:0;width:18px;height:18px;margin:-9px;border-radius:50%;background:rgb(30 26 20/.35);border:2px solid #fff;z-index:99999;pointer-events:none;transform:translate(-50px,-50px)';
    document.documentElement.append(dot);
    addEventListener('mousemove', (e) => (dot.style.transform = `translate(${e.clientX}px,${e.clientY}px)`), true);
  });
};
const size = { width: 960, height: 760 };
async function person() {
  const context = await browser.newContext({ baseURL: BASE, viewport: size, recordVideo: { dir: out, size } });
  await context.addInitScript(pointer);
  const page = await context.newPage();
  const began = Date.now();
  await page.goto(BASE);
  return { context, page, began };
}
const [a, b] = await Promise.all([person(), person()]);
const mine = await call(a.page, 'POST', '/demo');
await call(b.page, 'POST', '/demo');
await call(b.page, 'PATCH', '/me', { name: 'Sam Rivers', color: '#be123c' });
const { invite } = await call(a.page, 'POST', `/workspaces/${mine.workspaceId}/invites`, { role: 'member' });
await call(b.page, 'POST', `/invites/${invite.token}`);
for (const p of [a, b]) {
  await p.page.goto(`${BASE}/w/${mine.workspaceId}/b/${mine.boardId}`);
  await live(p.page);
  await p.page.getByRole('button', { name: /collapse|hide/i }).first().click({ timeout: 2000 }).catch(() => {});
}
await a.page.getByText('Sam Rivers here').waitFor();
const start = Date.now();

async function glide(page, to, steps = 28) {
  await page.mouse.move(to.x, to.y, { steps });
}
const middle = async (locator) => {
  const r = await locator.boundingBox();
  return { x: r.x + r.width / 2, y: r.y + Math.min(r.height / 2, 60) };
};
await pause(900);
// One person moves a task, the other one sees it.
await glide(a.page, await middle(card(a.page, 'Ask three hotels')));
await pause(300);
await a.page.mouse.down();
await glide(a.page, await middle(card(a.page, 'Pack and label')), 36);
await pause(250);
await a.page.mouse.up();
await pause(1600);
// The other one opens a task, ticks an item and answers.
await glide(b.page, await middle(card(b.page, 'Write the launch email')));
await card(b.page, 'Write the launch email').click();
const tick = b.page.getByRole('checkbox', { name: /Agree on the subject line/ });
await tick.waitFor();
await pause(500);
await glide(b.page, await middle(tick));
await tick.click();
await pause(900);
await b.page.getByPlaceholder('Write a comment. Ctrl+Enter posts.').pressSequentially('Subject line is settled. First draft tonight.', { delay: 28 });
await b.page.keyboard.press('Control+Enter');
await pause(1500);
await b.page.getByRole('button', { name: 'Close task' }).click();
await pause(600);
// The first one opens the same task and finds the answer.
await glide(a.page, await middle(card(a.page, 'Write the launch email')));
await card(a.page, 'Write the launch email').click();
await a.page.getByText('Subject line is settled').waitFor();
await a.page.getByText('Subject line is settled').scrollIntoViewIfNeeded();
await pause(2200);
const length = (Date.now() - start) / 1000;
for (const [name, p] of [['first', a], ['second', b]]) {
  const video = p.page.video();
  await p.context.close();
  await video.saveAs(path.join(out, `${name}.webm`));
  await video.delete();
  console.log(JSON.stringify({ name, skip: (start - p.began) / 1000, length }));
}
await browser.close();
