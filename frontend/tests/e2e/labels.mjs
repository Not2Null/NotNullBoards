// Workspace labels: create one in settings, apply it to a task, and see it on the board and in the list view.
import { playwright, openPage, shot, check, report, registerNew, makeBoard, addList, addTask } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const { browser, page, problems } = await openPage(pw);

try {
  await registerNew(page, 'Lena Labels', `l${tag}`);
  await makeBoard(page, `Labels ${tag}`, 'Board');
  await addList(page, 'To do');
  await addTask(page, 'To do', 'Fix the invoice');
  const boardUrl = page.url();

  await page.locator('a[href$="/settings"]:visible').first().click();
  await page.getByLabel('New label').fill('Customer');
  await page.getByRole('button', { name: 'Add label' }).click();
  await page.getByText('Customer', { exact: true }).first().waitFor({ timeout: 10000 });
  check(results, 'a label is created in workspace settings', true);
  await shot(page, 'labels-settings');

  await page.goto(boardUrl);
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: /^Task \d+: Fix the invoice$/ }).click();
  await page.locator('#task-title').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Add labels' }).click();
  await page.getByRole('option', { name: 'Customer' }).click();
  await page.getByRole('option', { name: 'Customer', selected: true }).waitFor({ timeout: 10000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Labels: Customer/ }).waitFor({ timeout: 10000 }).then(
    () => check(results, 'the label can be applied to a task', true),
    () => check(results, 'the label can be applied to a task', false),
  );
  await shot(page, 'labels-task-panel');
  await page.getByRole('button', { name: 'Close task' }).click();
  await page.waitForURL((u) => !u.pathname.includes('/t/'), { timeout: 10000 });
  await page.getByRole('navigation', { name: 'Board views' }).getByRole('link', { name: 'List' }).click();
  await page.getByRole('table', { name: 'Tasks on this board' }).waitFor({ timeout: 10000 });
  await page.getByRole('table').getByText('Customer', { exact: true }).first().waitFor({ timeout: 10000 }).then(
    () => check(results, 'the label shows in the list view', true),
    () => check(results, 'the label shows in the list view', false),
  );
  await shot(page, 'labels-list');
} catch (e) {
  check(results, 'labels run', false, e.message.split('\n')[0]);
  await shot(page, 'labels-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
