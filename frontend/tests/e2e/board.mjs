// The board's own tools: filters, “Move to” and Undo, the list for finished work, the list names on a phone, and
// dragging with the mouse in Arabic.
import { playwright, openPage, shot, check, report, call, makeAll, saved } from './lib.mjs';

const pw = await playwright();
const results = [];
const problems = [];
const yesterday = () => {
  const d = new Date(Date.now() - 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** A board with To do (Alpha, Bravo, Charlie) and Doing; Alpha is urgent and Charlie was due yesterday. */
async function setUp(page) {
  const made = await makeAll(page, ['Alpha', 'Bravo', 'Charlie']);
  const doing = (await call(page, 'POST', `/boards/${made.board}/lists`, { name: 'Doing' })).list.id;
  await call(page, 'PATCH', `/tasks/${made.tasks[0]}`, { version: 1, priority: 'urgent' });
  await call(page, 'PATCH', `/tasks/${made.tasks[2]}`, { version: 1, dueOn: yesterday() });
  return { ...made, doing };
}
/** The titles in a list as the server has them, in order. */
async function order(page, board, list) {
  const snapshot = await call(page, 'GET', `/boards/${board}`);
  return snapshot.tasks
    .filter((t) => t.listId === list && !t.archived)
    .sort((a, b) => (a.position < b.position ? -1 : 1))
    .map((t) => t.title)
    .join();
}
async function until(read, wanted) {
  let got;
  for (let i = 0; i < 50; i += 1) {
    got = await read();
    if (got === wanted) return got;
    await new Promise((r) => setTimeout(r, 100));
  }
  return got;
}
const live = (page, word = 'Live') => page.getByText(word, { exact: true }).first().waitFor({ state: 'attached', timeout: 15000 });

const desk = await openPage(pw);
const phone = await openPage(pw, { viewport: { width: 390, height: 844 }, touch: true });
const arabic = await openPage(pw, { locale: 'ar-EG' });
const other = await openPage(pw);

try {
  const page = desk.page;
  const a = await setUp(page);
  await page.goto(a.url);
  await live(page);
  const slips = page.locator('[data-slip]');
  // While a filter is on nothing can be dragged, so a slip is then an article and not a button.
  const slip = (title) => page.locator(`[data-slip][aria-label$=": ${title}"]`);
  await slip('Alpha').waitFor();

  // ----- Filters -----
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('button', { name: 'Urgent', exact: true }).click();
  await page.getByRole('button', { name: 'Filter · 1' }).waitFor();
  check(results, 'a filter narrows the board and is kept in the address', (await slips.count()) === 1 && /priority=urgent/.test(page.url()), new URL(page.url()).search);
  await page.keyboard.press('Escape');
  await shot(page, 'board-filtered');
  await page.reload();
  await live(page);
  await slip('Alpha').waitFor();
  check(results, 'the filter survives a reload', (await slips.count()) === 1);
  await page.getByRole('button', { name: 'Remove Urgent' }).click();
  await slip('Bravo').waitFor();
  check(results, 'its chip removes it', (await slips.count()) === 3 && !/priority=/.test(page.url()));

  await page.getByRole('button', { name: 'Mine', exact: true }).click();
  await page.getByText('No matching tasks').first().waitFor();
  check(results, '“Mine” shows only my tasks', (await slips.count()) === 0 && /person=/.test(page.url()));
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await slip('Alpha').waitFor();
  check(results, 'an emptied board offers to clear the filters', (await slips.count()) === 3);

  await page.keyboard.press('/');
  await page.keyboard.type('brav');
  await slip('Alpha').waitFor({ state: 'detached' });
  check(results, 'search narrows the board and is kept in the address', (await slips.count()) === 1 && /q=brav/.test(page.url()));
  await page.keyboard.press('Escape');
  await slip('Alpha').waitFor();

  // ----- Move to, and Undo -----
  await slip('Alpha').hover();
  await page.getByRole('button', { name: 'Move “Alpha” to…' }).click();
  const move = page.getByRole('dialog', { name: 'Move to…' });
  await move.getByLabel('List').selectOption({ label: 'Doing' });
  await shot(page, 'board-move-to');
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await page.getByText('Moved “Alpha” to Doing.').waitFor();
  check(results, '“Move to” puts a task in another list', (await until(() => order(page, a.board, a.doing), 'Alpha')) === 'Alpha');
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByText('Moved “Alpha” back.').waitFor();
  const back = await until(() => order(page, a.board, a.list), 'Alpha,Bravo,Charlie');
  check(results, 'Undo puts it back where it was', back === 'Alpha,Bravo,Charlie', back);

  // By keyboard alone: m, choose a place, Enter.
  await slip('Alpha').focus();
  await page.keyboard.press('m');
  await move.getByLabel('Position').selectOption('2');
  await move.getByRole('button', { name: 'Move', exact: true }).press('Enter');
  const down = await until(() => order(page, a.board, a.list), 'Bravo,Charlie,Alpha');
  check(results, '“m” moves a task by keyboard to a position', down === 'Bravo,Charlie,Alpha', down);
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.endsWith(': Alpha'));
  check(results, 'focus follows the task', true);
  // The closing dialog gives the focus back first, and the board sets it once more a moment later (60 ms). Let that happen
  // before the focus goes elsewhere. A timer of the page, set after the board's and longer, can only run after it.
  await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));

  // Somebody moves it again before Undo is pressed: it stays where they put it, and the message says why.
  await slip('Bravo').focus();
  await page.keyboard.press('m');
  await move.getByLabel('List').selectOption({ label: 'Doing' });
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await page.getByText('Moved “Bravo” to Doing.').waitFor();
  await until(() => order(page, a.board, a.doing), 'Bravo');
  await call(page, 'POST', `/tasks/${a.tasks[1]}/move`, { listId: a.list, afterId: null });
  await page.locator(`section[data-list="${a.list}"] [data-slip="${a.tasks[1]}"]`).waitFor();
  await page.getByText('Moved “Bravo” to Doing.').locator('..').getByRole('button', { name: 'Undo' }).click();
  await page.getByText('Can’t undo: “Bravo” has been moved again since.').waitFor();
  check(results, 'Undo says when it is no longer possible', (await order(page, a.board, a.list)) === 'Bravo,Charlie,Alpha');

  // ----- The list for finished work -----
  const late = page.getByText(/^Overdue, was due/);
  check(results, 'a past date is overdue', (await late.count()) === 1);
  await page.getByRole('button', { name: 'Options for list To do' }).click();
  const kept = saved(page, `/lists/${a.list}`);
  await page.getByRole('menuitem', { name: 'Use for finished work' }).click();
  await late.waitFor({ state: 'detached' });
  await page.getByText('Finished work. Tasks here are never overdue.').first().waitFor({ state: 'attached' });
  check(results, 'nothing in a finished list is overdue', true);
  check(results, 'the server takes the finished mark', (await kept).ok());
  await page.reload();
  await live(page);
  await slip('Charlie').waitFor();
  check(results, 'the finished mark is kept', (await late.count()) === 0 && (await page.getByText('Finished work. Tasks here are never overdue.').count()) > 0);
  await shot(page, 'board-finished-list');
  await page.goto(`${a.url}?due=overdue`);
  await live(page);
  await page.getByText('No matching tasks').first().waitFor();
  check(results, 'the overdue filter leaves finished work out', (await slips.count()) === 0);

  // ----- Writing several tasks: Enter stays in the line, several pasted lines can be several tasks -----
  await page.goto(a.url);
  await live(page);
  const line = page.getByLabel('Add a task to Doing');
  await line.fill('First line');
  await line.press('Enter');
  check(results, 'Enter adds a task and keeps the cursor for the next', await line.evaluate((el) => el === document.activeElement && el.value === ''));
  await line.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Two\nThree\nFour');
    const paste = new ClipboardEvent('paste', { clipboardData: clipboardData, bubbles: true, cancelable: true });
    // Firefox makes such an event with an empty clipboard of its own, whatever it is given.
    if (!paste.clipboardData.getData('text/plain')) Object.defineProperty(paste, 'clipboardData', { value: clipboardData });
    el.dispatchEvent(paste);
  });
  const paste = page.getByRole('dialog', { name: 'Add 3 tasks?' });
  const add3 = paste.getByRole('button', { name: 'Add 3 tasks' });
  await add3.and(page.locator(':focus')).waitFor({ timeout: 3000 });
  await add3.press('Enter');
  await paste.waitFor({ state: 'hidden' });
  const pasted = await until(() => order(page, a.board, a.doing), 'First line,Two,Three,Four');
  check(results, 'several pasted lines become tasks, in order', pasted === 'First line,Two,Three,Four', pasted);

  // ----- Somebody else changes things: marked for a moment, and the focus stays on the same task -----
  const { invite } = await call(page, 'POST', `/workspaces/${a.ws}/invites`, { role: 'member' });
  const O = other.page;
  await O.goto('/sign-in');
  await call(O, 'POST', '/auth/register', { name: 'Somebody Else', email: `else-${Date.now().toString(36)}@example.com`, password: 'correct horse 42' });
  await call(O, 'POST', '/invites/join', { token: invite.token });
  const mine = page.locator(`[data-slip="${a.tasks[0]}"]`);
  const theirs = page.locator(`[data-slip="${a.tasks[2]}"]`);
  await mine.focus();
  const version = async (id) => (await call(O, 'GET', `/boards/${a.board}`)).tasks.find((t) => t.id === id).version;
  await call(O, 'PATCH', `/tasks/${a.tasks[2]}`, { version: await version(a.tasks[2]), title: 'Charlie, changed' });
  await page.locator(`[data-slip="${a.tasks[2]}"][data-changed="true"]`).waitFor({ timeout: 5000 });
  const marked = Date.now();
  await page.locator(`[data-slip="${a.tasks[2]}"]:not([data-changed])`).waitFor({ timeout: 5000 });
  const stayed = Date.now() - marked;
  check(results, 'somebody else’s change is marked briefly', stayed > 500 && stayed < 2000 && /changed/.test(await theirs.innerText()), `${stayed} ms`);
  check(results, 'and the focus does not move', await mine.evaluate((el) => el === document.activeElement));
  await call(O, 'POST', `/tasks/${a.tasks[0]}/move`, { listId: a.doing, afterId: null });
  await page.locator(`section[data-list="${a.doing}"] [data-slip="${a.tasks[0]}"]`).waitFor({ timeout: 5000 });
  check(results, 'the focus goes with a task that somebody else moves', await mine.evaluate((el) => el === document.activeElement));

  // ----- A phone: one list at a time, named at the top -----
  const P = phone.page;
  const b = await setUp(P);
  await call(P, 'POST', `/boards/${b.board}/lists`, { name: 'Waiting for someone' });
  await call(P, 'POST', `/boards/${b.board}/lists`, { name: 'Done' });
  await P.goto(b.url);
  await live(P);
  const first = P.locator('[data-slip]').first();
  await first.waitFor();
  const lists = P.getByRole('navigation', { name: 'Lists' });
  const tab = (name) => lists.getByRole('button', { name: new RegExp(`^${name}`) });
  const current = () => lists.locator('[aria-current="true"]').innerText();
  check(results, 'the first list is named as the current one, with its count', /To do\s*3/.test(await current()), await current());
  for (const width of [390, 360]) {
    await P.setViewportSize({ width, height: width === 390 ? 844 : 740 });
    const top = Math.round((await first.boundingBox()).y);
    const sideways = await P.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(results, `at ${width} wide the first task starts high up and nothing scrolls sideways`, top <= 160 && sideways <= 0, `top ${top}, sideways ${sideways}`);
    await shot(P, `board-phone-${width}`);
  }
  await P.setViewportSize({ width: 390, height: 844 });
  await tab('Done').tap();
  await P.waitForFunction(() => {
    const done = [...document.querySelectorAll('[data-testid="columns"] section')].at(-1).getBoundingClientRect();
    return done.left >= -1 && done.right <= window.innerWidth + 1;
  });
  check(results, 'tapping a name brings that list into view', /Done/.test(await current()));
  // A swipe is the row scrolling: the names follow it.
  await P.evaluate((id) => document.getElementById(`column-${id}`).scrollIntoView({ inline: 'start', block: 'nearest' }), b.doing);
  await lists.locator('[aria-current="true"]', { hasText: 'Doing' }).waitFor();
  check(results, 'swiping the board marks the list in view', true);
  await P.reload();
  await live(P);
  await lists.locator('[aria-current="true"]', { hasText: 'Doing' }).waitFor();
  const atDoing = await P.locator(`#column-${b.doing}`).evaluate((el) => Math.abs(el.getBoundingClientRect().left) < 30);
  check(results, 'the phone comes back to the list it showed last', atDoing);
  await P.getByRole('button', { name: 'Add task', exact: true }).tap();
  const sheet = P.getByRole('dialog', { name: 'New task' });
  const chosen = await sheet.getByLabel('List').locator('option:checked').innerText();
  await sheet.getByLabel('Title').fill('Added from the bar');
  await sheet.getByRole('button', { name: 'Add task' }).tap();
  const added = await until(() => order(P, b.board, b.doing), 'Added from the bar');
  check(results, 'the bar at the foot adds to the list in view', chosen === 'Doing' && added === 'Added from the bar', `${chosen}: ${added}`);

  // ----- Arabic: the lists run from right to left, and the mouse drags the same way -----
  const A = arabic.page;
  const c = await setUp(A);
  await A.goto(c.url);
  await live(A, 'متصل');
  const bravo = A.locator(`[data-slip="${c.tasks[1]}"]`);
  await bravo.waitFor();
  const from = await bravo.boundingBox();
  const to = await A.locator(`section[data-list="${c.doing}"]`).boundingBox();
  check(results, 'in Arabic the second list is to the left of the first', to.x + to.width <= from.x, `${Math.round(to.x)} and ${Math.round(from.x)}`);
  await A.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await A.mouse.down();
  // Far down the empty part of the list: the whole column takes the drop.
  for (let i = 1; i <= 15; i += 1) {
    await A.mouse.move(from.x + from.width / 2 + ((to.x + to.width / 2 - from.x - from.width / 2) * i) / 15, from.y + ((to.y + to.height - 60 - from.y) * i) / 15);
  }
  await shot(A, 'board-arabic-dragging');
  await A.mouse.up();
  const dropped = await until(() => order(A, c.board, c.doing), 'Bravo');
  check(results, 'dragging with the mouse moves a task in Arabic', dropped === 'Bravo', dropped);
} catch (e) {
  check(results, 'board run', false, e.message.split('\n')[0]);
  await shot(desk.page, 'board-failure').catch(() => {});
  await shot(phone.page, 'board-failure-phone').catch(() => {});
} finally {
  problems.push(...desk.problems, ...phone.problems, ...arabic.problems, ...other.problems);
  await other.browser.close();
  await desk.browser.close();
  await phone.browser.close();
  await arabic.browser.close();
}
report(results, problems);
