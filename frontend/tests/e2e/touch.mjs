// Real touch input on a phone-sized page: holding a task and moving it sorts it, a quick swipe scrolls the list.
import { playwright, openPage, shot, check, report, call, makeAll, skip, ENGINE } from './lib.mjs';

const pw = await playwright();
const results = [];
// Playwright can only tap. Holding a finger down and moving it goes through Chrome's DevTools protocol.
if (ENGINE !== 'chrome') {
  for (const label of ['holding a task and moving it sorts it', 'a quick swipe scrolls the list and picks nothing up', 'the swipe moved no task', 'a task can be dragged to the next list'])
    skip(results, label, 'moving a finger needs the Chrome DevTools protocol');
  report(results, []);
  process.exit();
}
const { browser, context, page, problems } = await openPage(pw, { viewport: { width: 390, height: 780 }, touch: true });
page.setDefaultTimeout(15000);

try {
  const titles = ['One', 'Two', 'Three', ...Array.from({ length: 12 }, (_, i) => `More ${i + 1}`)];
  const { url, board, list } = await makeAll(page, titles);
  const other = (await call(page, 'POST', `/boards/${board}/lists`, { name: 'Doing' })).list.id;
  await page.goto(url);
  await page.getByText('Live', { exact: true }).waitFor();
  const middle = async (name) => {
    const r = await page.locator('article').filter({ hasText: name }).first().boundingBox();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  /** Puts a finger down, waits, moves it in steps and lifts it. Says whether a task was picked up. */
  async function finger([x, y], [toX, toY], { hold, linger = 0 }) {
    let lifted = false;
    await touch('touchStart', x, y);
    await page.waitForTimeout(hold);
    for (let i = 1; i <= 15; i += 1) {
      await touch('touchMove', x + ((toX - x) * i) / 15, y + ((toY - y) * i) / 15);
      await page.waitForTimeout(25);
      lifted ||= (await page.locator('[data-dragging="true"]').count()) > 0;
    }
    if (lifted) await shot(page, 'touch-lifted');
    await page.waitForTimeout(linger);
    await touch('touchEnd');
    return lifted;
  }
  const scrolled = () => page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('*')].reduce((most, el) => Math.max(most, el.scrollTop), 0));
  const order = async (l) => (await call(page, 'GET', `/boards/${board}`)).tasks.filter((t) => t.listId === l).sort((p, q) => (p.position < q.position ? -1 : 1)).map((t) => t.title);

  const [x, y] = await middle('One');
  const [, y3] = await middle('Three');
  const lifted = await finger([x, y], [x, y3 + 12], { hold: 450 });
  await page.waitForTimeout(700);
  const first = (await order(list)).slice(0, 3).join(' ');
  check(results, 'holding a task and moving it sorts it', lifted && first === 'Two Three One', `picked up: ${lifted}, order: ${first}`);

  const before = await scrolled();
  const from = await middle('More 2');
  const picked = await finger(from, [from[0], from[1] - 260], { hold: 0 });
  await page.waitForTimeout(500);
  const after = await scrolled();
  check(results, 'a quick swipe scrolls the list and picks nothing up', !picked && after > before + 100, `from ${before} to ${after}`);
  check(results, 'the swipe moved no task', (await order(list)).join() === ['Two', 'Three', 'One', ...titles.slice(3)].join());

  // To the next list: hold near the right edge until the board has moved over.
  await page.reload();
  await page.getByText('Live', { exact: true }).waitFor();
  const start = await middle('Two');
  await finger(start, [378, start[1]], { hold: 450, linger: 1500 });
  await page.waitForTimeout(700);
  check(results, 'a task can be dragged to the next list', (await order(other)).join() === 'Two', (await order(other)).join());
} catch (e) {
  check(results, 'touch run', false, e.message.split('\n')[0]);
  await shot(page, 'touch-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
