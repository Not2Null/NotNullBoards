// Smoke: landing renders, the demo opens a sample board, and the board shows its lists and tasks.
import { playwright, openPage, shot, check, report, BASE } from './lib.mjs';

const pw = await playwright();
const results = [];
const { browser, page, problems } = await openPage(pw);
const sockets = [];
const polls = [];
page.on('websocket', (ws) => ws.url().includes('/socket.io/') && sockets.push(ws.url()));
page.on('request', (r) => r.url().includes('/socket.io/') && polls.push(r.url()));
try {
  await page.goto(BASE + '/');
  await page.getByRole('button', { name: 'Try the demo' }).waitFor();
  await shot(page, 'smoke-landing');
  check(results, 'landing shows the demo button', true);

  await page.getByRole('button', { name: 'Try the demo' }).click();
  await page.waitForURL(/\/w\/[^/]+\/b\/[^/]+/, { timeout: 15000 });
  await page.getByText('To do', { exact: true }).first().waitFor({ timeout: 15000 });
  await shot(page, 'smoke-board');
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 10000 });
  check(results, 'demo opens a board with lists', true, page.url());
  check(results, 'board reports live', true);
  // The upgrade goes through the web server, which its makers don't document. This notices if it ever stops working.
  check(results, 'live updates use WebSocket through the web server, and nothing else', sockets.length > 0 && sockets.every((u) => u.includes('transport=websocket')) && polls.length === 0, `${sockets.length} sockets, ${polls.length} polls`);
} catch (e) {
  check(results, 'smoke run', false, e.message.split('\n')[0]);
  await shot(page, 'smoke-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
