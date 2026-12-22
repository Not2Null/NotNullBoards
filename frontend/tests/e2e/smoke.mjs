// Smoke: landing renders, the demo opens a sample board, and the board shows its lists and tasks.
import { playwright, openPage, shot, check, report, BASE } from './lib.mjs';

const pw = await playwright();
const results = [];
const { browser, page, problems } = await openPage(pw);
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
} catch (e) {
  check(results, 'smoke run', false, e.message.split('\n')[0]);
  await shot(page, 'smoke-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
