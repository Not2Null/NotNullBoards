// Moving tasks by mouse and by keyboard alone, with announcements, and checking the result survives a reload.
import { playwright, openPage, shot, check, report, registerNew, makeBoard, addList, addTask, saved } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const { browser, page, problems } = await openPage(pw, { viewport: { width: 1280, height: 860 } });

const slip = (title) => page.getByRole('button', { name: new RegExp(`^Task \\d+: ${title}$`) });

async function listOf(title) {
  await slip(title).click();
  const value = await page.getByTestId('task-panel').getByRole('combobox', { name: 'List', exact: true }).evaluate((el) => el.selectedOptions[0]?.textContent ?? '');
  await page.getByRole('button', { name: 'Close task' }).click();
  await page.waitForURL((u) => !u.pathname.includes('/t/'));
  return value?.trim();
}

try {
  await registerNew(page, 'Dana Drag', `d${tag}`);
  await makeBoard(page, `Drag ${tag}`, 'Sprint');
  await addList(page, 'To do');
  await addList(page, 'Done');
  await addTask(page, 'To do', 'Alpha');
  await addTask(page, 'To do', 'Bravo');
  await addTask(page, 'To do', 'Charlie');
  check(results, 'board ready with three tasks in To do', true);
  const boardUrl = page.url();

  // Mouse: drag Bravo onto the Done list.
  const from = await slip('Bravo').boundingBox();
  const to = await page.getByLabel('Add a task to Done').boundingBox();
  if (!from || !to) throw new Error('no boxes for drag');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(from.x + ((to.x + to.width / 2 - from.x - from.width / 2) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
  }
  // Let go only once the board says where the task is, as a hand does. Playwright's WebKit can deliver the release before
  // the last move has been drawn.
  await page.getByText(/Over Done/).waitFor({ state: 'attached', timeout: 8000 });
  const dropped = saved(page, '/move');
  await page.mouse.up();
  await page.getByText(/Dropped Bravo in Done/).waitFor({ state: 'attached', timeout: 8000 }).then(
    () => check(results, 'mouse drop is announced', true),
    () => check(results, 'mouse drop is announced', false),
  );
  await dropped;
  await page.reload();
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  const bravoList = await listOf('Bravo');
  check(results, 'mouse move persists after reload', bravoList === 'Done', `list: ${bravoList}`);
  await shot(page, 'drag-after-mouse');

  // Keyboard only: focus Alpha, pick up, move right into Done, drop.
  await slip('Alpha').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await shot(page, 'drag-keyboard-holding');
  await page.keyboard.press('Space');
  await page.getByText(/Dropped Alpha in Done/).waitFor({ state: 'attached', timeout: 8000 }).then(
    () => check(results, 'keyboard move drops and announces', true),
    () => check(results, 'keyboard move drops and announces', false),
  );
  check(results, 'keyboard move lands in Done', (await listOf('Alpha')) === 'Done');

  // The message about the move offers to undo it.
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await page.waitForTimeout(500);
  check(results, 'undo puts the task back in To do', (await listOf('Alpha')) === 'To do');

  // Escape cancels a keyboard move and leaves the task where it was.
  await slip('Charlie').focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.getByText(/Move cancelled\. Charlie stayed where it was/).waitFor({ state: 'attached', timeout: 5000 }).then(
    () => check(results, 'Escape cancels with an announcement', true),
    () => check(results, 'Escape cancels with an announcement', false),
  );
  check(results, 'cancelled move leaves the task in To do', (await listOf('Charlie')) === 'To do');
  await page.goto(boardUrl);
} catch (e) {
  check(results, 'drag run', false, e.message.split('\n')[0]);
  await shot(page, 'drag-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
