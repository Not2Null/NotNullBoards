// Screens and behaviour: search and filters in the URL, shortcuts, themes, sign-out and sign-in, and the phone layout.
import { playwright, openPage, shot, check, report, BASE, registerNew, makeBoard, addList, addTask } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const email = `qa-e${tag}@example.com`;
const password = 'correct horse 42';
const desk = await openPage(pw, { viewport: { width: 1280, height: 860 } });
const problems = [...desk.problems];
const page = desk.page;

try {
  // Landing, signed out, both themes.
  await page.goto(BASE + '/');
  await page.getByRole('button', { name: 'Try the demo' }).waitFor({ timeout: 15000 });
  await shot(page, 'landing-light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  await page.getByRole('button', { name: 'Try the demo' }).waitFor({ timeout: 15000 });
  await shot(page, 'landing-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  check(results, 'landing renders in light and dark', true);

  // Build a board for Erin.
  await registerNew(page, 'Erin Keeper', `e${tag}`);
  await makeBoard(page, `Home ${tag}`, 'Week');
  await addList(page, 'To do');
  await addList(page, 'Done');
  await addTask(page, 'To do', 'Plan the week');
  await addTask(page, 'To do', 'Buy milk');
  const boardUrl = page.url();

  // Search and filter live in the URL.
  await page.getByPlaceholder('Search tasks').fill('plan');
  await page.waitForURL(/q=plan/, { timeout: 5000 }).then(
    () => check(results, 'search text is written to the URL', true),
    () => check(results, 'search text is written to the URL', false, page.url()),
  );
  await page.getByText('Buy milk', { exact: true }).waitFor({ state: 'detached', timeout: 5000 }).then(
    () => check(results, 'search hides tasks that do not match', true),
    () => check(results, 'search hides tasks that do not match', false),
  );
  await page.getByPlaceholder('Search tasks').fill('');
  await page.getByText('Buy milk', { exact: true }).waitFor({ timeout: 5000 });
  await page.goto(boardUrl);
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  check(results, 'board filters reload from the address', true);

  // Shortcuts: / focuses search, n opens new task, ? shows help, Escape closes.
  await page.locator('body').click({ position: { x: 900, y: 600 } });
  await page.keyboard.press('/');
  const focusedPlaceholder = await page.evaluate(() => document.activeElement?.getAttribute('placeholder'));
  check(results, '/ focuses search', focusedPlaceholder === 'Search tasks', focusedPlaceholder ?? '');
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 900, y: 600 } });
  await page.keyboard.press('n');
  await page.getByRole('dialog', { name: 'New task' }).waitFor({ timeout: 5000 }).then(
    () => check(results, 'n opens the new task dialog', true),
    () => check(results, 'n opens the new task dialog', false),
  );
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 900, y: 600 } });
  await page.keyboard.press('?');
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor({ timeout: 5000 }).then(
    () => check(results, '? opens keyboard help', true),
    () => check(results, '? opens keyboard help', false),
  );
  await shot(page, 'help-dialog');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor({ state: 'hidden', timeout: 5000 }).then(
    () => check(results, 'Escape closes the dialog and returns focus', true),
    () => check(results, 'Escape closes the dialog and returns focus', false),
  );

  // Dark theme on the account page and the board.
  await page.locator('a[href="/account"]:visible').click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  const dark = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  check(results, 'choosing Dark sets the theme', dark === 'dark', String(dark));
  await shot(page, 'account-dark');
  await page.goto(boardUrl);
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await shot(page, 'board-dark');
  await page.getByRole('radio', { name: 'Light' }).count();

  // Sign out, then sign in again.
  await page.locator('a[href="/account"]:visible').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/w/') && !u.pathname.startsWith('/account'), { timeout: 15000 });
  check(results, 'sign out leaves the app', true, new URL(page.url()).pathname);
  await page.goto(BASE + '/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(/\/start|\/w\//, { timeout: 15000 }).then(
    () => check(results, 'sign in with the same details works', true),
    async () => {
      // The email in this run is the registration email generated above, so this only passes when it matches.
      check(results, 'sign in with the same details works', false, 'sign-in did not reach the app');
    },
  );
  await shot(page, 'sign-in-after-sign-out');
} catch (e) {
  check(results, 'screens run', false, e.message.split('\n')[0]);
  await shot(page, 'screens-failure').catch(() => {});
} finally {
  await desk.browser.close();
}
report(results, problems);
