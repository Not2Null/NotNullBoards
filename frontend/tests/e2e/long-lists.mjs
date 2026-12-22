// Moving tasks in lists that are much longer than the screen. Only slips near the view are connected for dragging
// (components/board/dragging.tsx), so this goes far beyond them: with the keyboard, with the mouse at the edge, to another list.
import { playwright, openPage, shot, check, report, call, makeAll } from './lib.mjs';

const pw = await playwright();
const results = [];
const { browser, page, problems } = await openPage(pw, { viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(15000);

try {
  const names = (letter) => Array.from({ length: 80 }, (_, i) => `${letter} ${i + 1}`);
  const { url, board, list } = await makeAll(page, names('A'));
  const other = (await call(page, 'POST', `/boards/${board}/lists`, { name: 'Doing' })).list.id;
  for (const title of names('B')) await call(page, 'POST', `/lists/${other}/tasks`, { title });
  await page.goto(url);
  await page.getByText('Live', { exact: true }).waitFor();
  const slip = (title) => page.getByRole('button', { name: new RegExp(`^Task \\d+: ${title}$`) });
  const order = async (l) => (await call(page, 'GET', `/boards/${board}`)).tasks.filter((t) => t.listId === l).sort((p, q) => (p.position < q.position ? -1 : 1)).map((t) => t.title);
  const said = async (title) => {
    const line = page.getByText(new RegExp(`Dropped ${title} in `));
    await line.waitFor({ state: 'attached' });
    await page.waitForTimeout(400);
    return Number(/position (\d+)/.exec(await line.first().textContent())[1]);
  };

  // With the keyboard, about as fast as a key that is held down.
  await slip('A 1').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(35);
  }
  await page.keyboard.press('Space');
  const down = await said('A 1');
  const at = (await order(list)).indexOf('A 1') + 1;
  check(results, 'forty steps down with the keyboard are forty places', down === 41 && at === 41, `said ${down}, is ${at}`);
  check(results, 'and the focus is still on the task', await slip('A 1').evaluate((el) => el === document.activeElement));

  // To the other list, at about the same height: far below its first slips.
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  await page.evaluate((id) => document.getElementById(`tasks-${id}`).scrollTo(0, 2500), other);
  await page.waitForTimeout(200);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await page.keyboard.press('Space');
  const across = await said('A 1');
  const there = (await order(other)).indexOf('A 1') + 1;
  check(results, 'and to the middle of another long list', across === there && there > 20, `said ${across}, is ${there}`);
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.endsWith(': A 1'), null, { timeout: 3000 }).then(
    () => check(results, 'where it has the focus again', true),
    () => check(results, 'where it has the focus again', false),
  );

  // With the mouse: held at the lower edge, the list scrolls until its end.
  const body = page.locator(`#tasks-${list}`);
  for (const id of [list, other]) await page.evaluate((l) => document.getElementById(`tasks-${l}`).scrollTo(0, 0), id);
  await page.waitForTimeout(300);
  const from = await slip('A 3').boundingBox();
  const box = await body.boundingBox();
  // A slip that nobody can see has no reason to change while others are dragged.
  await page.evaluate((id) => {
    window.touched = 0;
    const far = [...document.querySelectorAll(`#tasks-${id} [data-slip]`)].slice(45);
    const seen = new MutationObserver((m) => (window.touched += m.length));
    for (const el of far) seen.observe(el.parentElement, { attributes: true, subtree: true, childList: true });
  }, other);
  await page.mouse.move(from.x + 60, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(from.x + 64, from.y + 40, { steps: 4 });
  await page.mouse.move(from.x + 64, box.y + box.height - 12, { steps: 10 });
  await page.waitForFunction((id) => ((el) => el.scrollTop + el.clientHeight > el.scrollHeight - 400)(document.getElementById(`tasks-${id}`)), list);
  await page.mouse.move(from.x + 64, box.y + box.height / 2, { steps: 5 });
  await page.waitForTimeout(400);
  await shot(page, 'long-lists-held');
  await page.mouse.up();
  const dropped = await said('A 3');
  const now = (await order(list)).indexOf('A 3') + 1;
  check(results, 'a list scrolls while a task is held at its edge, and takes it there', dropped === now && now > 55, `said ${dropped}, is ${now}`);
  check(results, 'slips far from the view are left alone during a drag', (await page.evaluate(() => window.touched)) === 0, `${await page.evaluate(() => window.touched)} changes`);
  check(results, 'nothing is left of the movement', await page.evaluate(() => [...document.querySelectorAll('[data-slip]')].every((el) => !el.parentElement.style.transform)));

  // What a far slip doesn't draw is there when it comes into view.
  const last = slip('B 80');
  await last.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => !document.querySelector('[data-slip][aria-label$=": B 80"]').parentElement.dataset.far);
  check(results, 'a slip that comes into view is complete', await last.getByText(/^#\d+$/).isVisible());
  await last.focus();
  await page.keyboard.press('m');
  check(results, 'and can be moved with the dialog', await page.getByRole('dialog').waitFor().then(() => true, () => false));

  // As a table the same tasks scroll inside it, and the page itself stays the size of the window.
  await page.goto(`${url}/list`);
  await page.getByRole('table').waitFor();
  const tall = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  check(results, 'a long table scrolls inside itself, not the page', tall[0] <= tall[1], `${tall[0]} in ${tall[1]}`);
} catch (e) {
  check(results, 'long lists run', false, e.message.split('\n')[0]);
  await shot(page, 'long-lists-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
