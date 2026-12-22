// The task panel on a phone: the whole screen with one way back, the comment field that stays above the keyboard,
// mentions and pickers by touch, and nothing wider than the screen.
import { playwright, openPage, shot, check, report, call, makeAll } from './lib.mjs';

const pw = await playwright();
const results = [];
const { browser, page, problems } = await openPage(pw, { viewport: { width: 390, height: 844 }, touch: true });
page.setDefaultTimeout(10000);
const panel = page.getByTestId('task-panel');
const comment = page.getByRole('textbox', { name: 'Write a comment' });

try {
  const { url, tasks } = await makeAll(page, ['Water the plants on the long balcony before the heat arrives']);
  const id = tasks[0];
  const { task } = await call(page, 'GET', `/tasks/${id}`);
  await call(page, 'PATCH', `/tasks/${id}`, {
    version: task.version,
    description: 'Twice a day in August. https://example.com/a-very-long-address-that-has-to-break-somewhere-on-a-narrow-screen/indeed',
    checklist: Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, text: `Pot number ${i + 1}`, done: i < 3 })),
  });
  for (let i = 0; i < 4; i += 1) await call(page, 'POST', `/tasks/${id}/comments`, { body: `Note ${i + 1}: still dry at the far end.` });

  await page.goto(`${url}/t/${id}`);
  await panel.getByText('Note 4').waitFor();
  const box = await panel.boundingBox();
  check(results, 'the task is the whole screen', box.x === 0 && box.y === 0 && box.width === 390 && box.height === 844, JSON.stringify(box));
  const back = panel.getByRole('link', { name: 'Back to board' });
  check(results, 'there is one way back', (await back.isVisible()) && !(await panel.getByRole('button', { name: 'Close task' }).isVisible()));

  const small = await panel.evaluate((el) =>
    [...el.querySelectorAll('button, a[href], select, textarea, input[type="checkbox"]')]
      .map((c) => (c.type === 'checkbox' ? c.closest('label') : c))
      .filter((c) => c.getClientRects().length && !c.closest('p'))
      .filter((c) => c.getBoundingClientRect().height < 43.5)
      .map((c) => `${c.tagName} ${c.getAttribute('aria-label') ?? c.textContent.slice(0, 20)} ${c.getBoundingClientRect().height}`),
  );
  check(results, 'every control is at least 44 px high', small.length === 0, small.join(', '));
  check(results, 'nothing is wider than the screen', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);

  const inside = async (height = page.viewportSize().height) => {
    const field = await comment.boundingBox();
    const post = await panel.getByRole('button', { name: 'Post comment' }).boundingBox();
    return { field: field.y + field.height, post: post.y + post.height, height, ok: field.y >= 0 && field.y + field.height <= height && post.y + post.height <= height };
  };
  check(results, 'the comment field is at the foot of the screen', (await inside()).ok);
  await shot(page, 'task-phone');

  // The keyboard takes the lower half. There is no real one in a test, so the visible part is said to be smaller while
  // the window stays as it is: that is what a phone does, and dvh alone doesn't follow it.
  const visible = (height) =>
    page.evaluate((h) => {
      const view = window.visualViewport;
      if (h) Object.defineProperty(view, 'height', { configurable: true, get: () => h });
      else delete view.height;
      view.dispatchEvent(new Event('resize'));
    }, height);
  await comment.tap();
  await visible(460);
  await page.waitForTimeout(200);
  const at = await inside(460);
  check(results, 'with the keyboard open the field and the button stay in sight', at.ok, JSON.stringify(at));
  await comment.pressSequentially('All watered @');
  await page.getByRole('listbox', { name: 'People to mention' }).waitFor();
  const list = await page.getByRole('listbox', { name: 'People to mention' }).boundingBox();
  check(results, 'the people to mention fit above the field', list.y >= 0 && list.y + list.height <= 460, JSON.stringify(list));
  await shot(page, 'task-phone-keyboard');
  await page.getByRole('listbox', { name: 'People to mention' }).getByRole('option').first().tap();
  check(results, 'a tap puts the name in and keeps the keyboard', /All watered @Person \d+ /.test(await comment.inputValue()) && (await comment.evaluate((el) => el === document.activeElement)));
  await panel.getByRole('button', { name: 'Post comment' }).tap();
  await panel.getByText('All watered').waitFor();
  check(results, 'the comment is posted', (await comment.inputValue()) === '');
  await visible(0);

  // Choices come up as a sheet.
  await panel.getByRole('button', { name: 'Add due date' }).tap();
  const sheet = page.getByRole('dialog', { name: 'Choose a due date' });
  await sheet.waitFor();
  await page.waitForTimeout(400); // the sheet has arrived
  await shot(page, 'task-phone-due');
  await sheet.getByRole('button', { name: /^Today/ }).tap();
  await panel.getByRole('button', { name: /^Due .*Select to change/ }).waitFor();
  check(results, 'a due date is chosen from a sheet', (await call(page, 'GET', `/tasks/${id}`)).task.dueOn !== null);
  await panel.getByRole('button', { name: 'Add priority' }).tap();
  await page.getByRole('option', { name: /High/ }).tap();
  await panel.getByRole('button', { name: /^Priority: High/ }).waitFor();
  check(results, 'and a priority', true);

  await page.setViewportSize({ width: 360, height: 740 });
  check(results, 'at 360 wide nothing is wider than the screen', (await panel.evaluate((el) => [...el.querySelectorAll('*')].every((n) => !n.getClientRects().length || n.getBoundingClientRect().right <= 361))));
  await back.tap();
  await panel.waitFor({ state: 'hidden' });
  check(results, '“Back to board” goes back', new URL(page.url()).pathname === url);
} catch (e) {
  check(results, 'task phone run', false, e.message.split('\n').slice(0, 3).join(' '));
  await shot(page, 'task-phone-failure').catch(() => {});
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
report(results, problems);
process.exit();
