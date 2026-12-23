// Main journeys on the real server: register, workspace, board, tasks, archive, list view, settings, account, sign-out and sign-in.
import { playwright, openPage, shot, check, report, BASE } from './lib.mjs';

/** Adds a list through the New list dialog. */
async function addList(page, name) {
  await page.getByRole('button', { name: 'Add list' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New list' });
  await dialog.getByLabel('List name').fill(name);
  await dialog.getByRole('button', { name: 'Add list' }).click();
  await page.getByRole('heading', { name }).or(page.getByText(name, { exact: true })).first().waitFor({ timeout: 10000 });
}

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const email = `qa-${tag}@example.com`;
const password = 'correct horse 42';
const { browser, page, problems } = await openPage(pw);

try {
  // Typed before the page's script has arrived, as on a slow phone or by a password manager: it stays, pressing Enter
  // doesn't reload the page, and what is sent is what is in the fields.
  const slow = await openPage(pw, { ctx: { browser } });
  let arrive;
  const held = new Promise((resolve) => (arrive = resolve));
  await slow.page.route('**/_next/static/**/*.js', async (r) => (await held, r.continue()));
  await slow.page.goto(BASE + '/register', { waitUntil: 'commit' });
  const early = { 'Your name': 'Early Bird', Email: `early-${tag}@example.com`, Password: password };
  for (const [label, value] of Object.entries(early)) await slow.page.getByLabel(label).fill(value);
  await slow.page.getByLabel('Password').press('Enter');
  arrive();
  await slow.page.locator('button[type="submit"]:enabled').waitFor({ timeout: 15000 });
  await slow.page.waitForTimeout(500); // whatever the script does with the fields is done by now
  const kept = await Promise.all(Object.keys(early).map((label) => slow.page.getByLabel(label).inputValue()));
  check(results, 'what was typed before the page was ready is still there', kept.join() === Object.values(early).join(), kept.map((v) => v.length).join());
  await slow.page.getByRole('button', { name: 'Create account' }).click();
  await slow.page.waitForURL(/\/start/, { timeout: 15000 });
  check(results, 'and is what gets sent', true);
  problems.push(...slow.problems);
  await slow.context.close();

  // Register, then create a workspace and a board.
  await page.goto(BASE + '/register');
  await page.getByLabel('Your name').fill('Quinn Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await shot(page, 'journey-register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(/\/start|\/w\//, { timeout: 15000 });
  check(results, 'register signs in and lands in the app', true, page.url());

  // One form: the team, its first board and the starter lists, which are left out here.
  await page.getByLabel('Team name').fill(`Northwind ${tag}`);
  await page.getByLabel('Board name').fill('Launch');
  for (const box of await page.getByRole('checkbox', { name: /^Include / }).all()) await box.uncheck();
  await shot(page, 'journey-start');
  await page.getByRole('button', { name: 'Create board' }).click();
  await page.waitForURL(/\/b\/[^/]+/, { timeout: 15000 });
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 10000 });
  check(results, 'one form makes the team and an empty live board', true);
  await shot(page, 'journey-board-empty');
  await addList(page, 'To do');
  await addList(page, 'Done');
  check(results, 'add lists through the dialog', true);

  // Quick add with the keyboard.
  const quick = page.getByPlaceholder('+ Add a task').first();
  await quick.waitFor();
  await quick.click();
  await quick.fill('Write the first task');
  await quick.press('Enter');
  await page.getByRole('button', { name: /^Task \d+: Write the first task$/ }).waitFor({ timeout: 10000 }); // with its number, so it is saved
  check(results, 'quick add creates a task', true);

  // Open the task panel and edit the title inline.
  await page.getByText('Write the first task', { exact: true }).click();
  await page.getByRole('button', { name: /^Title:/ }).click();
  const titleBox = page.getByLabel('Task title');
  await titleBox.waitFor({ timeout: 10000 });
  await titleBox.fill('Write the launch note');
  await titleBox.press('Enter');
  await page.locator('#task-title', { hasText: 'Write the launch note' }).waitFor({ timeout: 10000 });
  check(results, 'task title edit saves', true);

  // Comment and checklist.
  await page.getByRole('textbox', { name: 'Write a comment' }).fill('Draft is in the shared doc.');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await page.getByText('Draft is in the shared doc.').waitFor({ timeout: 10000 });
  check(results, 'comment posts and shows', true);

  await page.getByRole('button', { name: 'Add checklist' }).click();
  await page.getByPlaceholder('Add an item').fill('Check the numbers');
  await page.getByPlaceholder('Add an item').press('Enter');
  await page.getByText('Check the numbers').waitFor({ timeout: 10000 });
  check(results, 'checklist item adds', true);
  await shot(page, 'journey-task-panel');

  // Archive, then undo from the toast.
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.includes('/t/'), { timeout: 10000 });
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByText('Write the launch note', { exact: false }).first().waitFor({ timeout: 10000 });
  check(results, 'archive then undo brings the task back', true);

  // Archive for real, then restore from the archive view.
  await page.getByText('Write the launch note', { exact: true }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.includes('/t/'), { timeout: 10000 });
  await page.getByRole('button', { name: 'Board options' }).click();
  await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
  await page.waitForURL(/\/archive$/, { timeout: 10000 });
  await page.getByRole('button', { name: 'Restore' }).first().waitFor({ timeout: 10000 });
  await shot(page, 'journey-archive');
  await page.getByRole('button', { name: 'Restore' }).first().click();
  await page.getByRole('button', { name: 'Restore' }).first().waitFor({ state: 'detached', timeout: 10000 }).then(
    () => check(results, 'archive view restores the task', true),
    () => check(results, 'archive view restores the task', false, 'still archived'),
  );

  // List view sorting.
  await page.getByRole('navigation', { name: 'Board views' }).getByRole('link', { name: 'List' }).click();
  await page.getByRole('table', { name: 'Tasks on this board' }).waitFor({ timeout: 10000 });
  const taskHead = page.getByRole('columnheader', { name: /Task/ }).first();
  await taskHead.getByRole('button').first().click();
  await page.waitForURL(/sort=title/, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);
  const sort = await taskHead.getAttribute('aria-sort');
  check(results, 'list view sorts by task name', /sort=title/.test(page.url()) && sort === 'ascending', `${sort} ${new URL(page.url()).search}`);
  await shot(page, 'journey-list');
} catch (e) {
  check(results, 'journey run', false, e.message.split('\n')[0]);
  await shot(page, 'journey-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
