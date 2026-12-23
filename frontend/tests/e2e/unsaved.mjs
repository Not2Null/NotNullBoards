// What a person typed or ticked must not get lost: failed saves, conflicts, dates typed on the keyboard, long read-only text.
import { playwright, openPage, shot, check, report, call, makeAll, holdEvents, skip, ENGINE } from './lib.mjs';

const pw = await playwright();
const results = [];
const { browser, page, problems } = await openPage(pw);
page.setDefaultTimeout(15000);
const hold = await holdEvents(page);
const box = page.getByRole('textbox', { name: 'Description' });
const live = () => page.getByText('Live', { exact: true }).waitFor();

try {
  const { url, tasks } = await makeAll(page, ['Water the plants', 'Paint the door', 'Pack the van', 'Read the notes']);
  const read = async (id) => (await call(page, 'GET', `/tasks/${id}`)).task;

  // A failed save keeps the text, also after closing the task, until it is saved.
  let id = tasks[0];
  await page.goto(`${url}/t/${id}`);
  await live();
  let broken = true;
  await page.route(/\/api\/tasks\//, (r) => (broken && r.request().method() === 'PATCH' ? r.abort() : r.continue()));
  await box.fill('Twenty minutes of careful writing');
  await box.blur();
  const failed = page.getByRole('alert').filter({ hasText: 'Your text is still here' });
  await failed.waitFor();
  check(results, 'text stays in the box when the save fails', (await box.inputValue()) === 'Twenty minutes of careful writing');
  await shot(page, 'unsaved-failed');
  await page.getByRole('button', { name: 'Close task' }).click();
  await page.getByRole('button', { name: /^Task \d+: Water the plants$/ }).click();
  await box.waitFor();
  check(results, 'text is still there after closing and opening the task', (await box.inputValue()) === 'Twenty minutes of careful writing');
  broken = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Try again' }).waitFor({ state: 'hidden' });
  await page.waitForFunction((t) => fetch(`/api/tasks/${t}`).then((r) => r.json()).then((d) => d.task.description === 'Twenty minutes of careful writing'), id);
  check(results, '“Try again” saves it', true);

  broken = true;
  await page.getByRole('button', { name: /^Title:/ }).click();
  await page.getByLabel('Task title').fill('A title that fails');
  await page.getByLabel('Task title').press('Enter');
  await failed.waitFor();
  check(results, 'a title that failed to save stays in its field', (await page.getByLabel('Task title').inputValue()) === 'A title that fails');
  await page.getByRole('button', { name: 'Discard my text' }).click();
  await page.locator('h2#task-title', { hasText: 'Water the plants' }).waitFor();
  check(results, '“Discard my text” brings back the saved title', true);
  broken = false;

  // A conflict shows both texts.
  id = tasks[1];
  await page.goto(`${url}/t/${id}`);
  await live();
  await box.waitFor();
  hold.on = true;
  await call(page, 'PATCH', `/tasks/${id}`, { version: 1, description: 'Their words' });
  await box.fill('My long text');
  await box.blur();
  const conflict = page.getByRole('alert').filter({ hasText: 'changed while you were editing' });
  await conflict.waitFor();
  const said = await conflict.innerText();
  check(results, 'a conflict shows both texts', said.includes('Their words') && said.includes('My long text'), said.replace(/\s+/g, ' ').slice(0, 160));
  check(results, 'my text is still in the box', (await box.inputValue()) === 'My long text');
  await shot(page, 'unsaved-conflict');
  await page.getByRole('button', { name: 'Keep my changes' }).click();
  await conflict.waitFor({ state: 'hidden' });
  check(results, '“Keep my changes” saves my text', (await read(id)).description === 'My long text');

  // A checklist conflict keeps what the other person added.
  id = tasks[2];
  hold.on = false;
  await call(page, 'PATCH', `/tasks/${id}`, { version: 1, checklist: [{ id: 'one', text: 'One', done: false }] });
  await page.goto(`${url}/t/${id}`);
  await live();
  await page.getByRole('checkbox', { name: 'Not done: One' }).waitFor();
  hold.on = true;
  await call(page, 'PATCH', `/tasks/${id}`, { version: 2, checklist: [{ id: 'one', text: 'One', done: false }, { id: 'two', text: 'Added by somebody else', done: false }] });
  await page.getByRole('checkbox', { name: 'Not done: One' }).click();
  await page.getByRole('button', { name: 'Keep my changes' }).click();
  await conflict.waitFor({ state: 'hidden' });
  const items = (await read(id)).checklist.map((c) => `${c.text}:${c.done}`).join(', ');
  check(results, '“Keep my changes” on a checklist keeps the other person’s new item', items === 'One:true, Added by somebody else:false', items);
  hold.on = false;

  // The date field, typed key by key and then left half finished.
  const sent = [];
  page.on('request', (r) => r.method() === 'PATCH' && sent.push(JSON.parse(r.postData()).dueOn));
  await page.getByRole('button', { name: 'Add due date' }).click();
  const due = page.locator('input[type=date]');
  await due.waitFor();
  // Playwright's WebKit on Windows has no date field: it shows a plain text field, where neither step means anything.
  if (ENGINE === 'webkit' && (await due.evaluate((el) => el.type)) !== 'date') {
    for (const label of ['a due date can be typed on the keyboard', 'a half-finished date keeps the saved one'])
      skip(results, label, 'this build of WebKit has no date field');
  } else {
    await due.focus();
    // Chrome and Firefox go on to the next part by themselves. WebKit waits for an arrow or Tab, on an empty page as well.
    for (const key of ENGINE === 'webkit' ? ['0', '3', 'ArrowRight', '1', '5', 'ArrowRight', '2', '0', '2', '7'] : '03152027') {
      await page.keyboard.press(key);
      await page.waitForTimeout(120);
    }
    await page.getByRole('button', { name: 'Clear date' }).waitFor();
    await page.waitForFunction((t) => fetch(`/api/tasks/${t}`).then((r) => r.json()).then((d) => d.task.dueOn === '2027-03-15'), id);
    check(results, 'a due date can be typed on the keyboard', sent.join() === '2027-03-15', sent.join());
    await due.focus();
    await page.keyboard.press('Delete');
    await due.blur();
    await page.getByText('That date wasn’t saved.', { exact: false }).waitFor();
    check(results, 'a half-finished date keeps the saved one', (await due.inputValue()) === '2027-03-15' && (await read(id)).dueOn === '2027-03-15');
  }

  // A long description that can't be edited can still be read with the keyboard.
  id = tasks[3];
  await call(page, 'PATCH', `/tasks/${id}`, { version: 1, description: Array.from({ length: 80 }, (_, i) => `Line ${i}`).join('\n'), archived: true });
  await page.goto(`${url}/archive/t/${id}`);
  // It is words on the page rather than a field, and the panel scrolls from where the focus starts.
  const last = page.getByText('Line 79');
  await last.waitFor();
  await page.locator('h2#task-title').focus();
  const seen = () => last.evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight);
  const before = await seen();
  for (let i = 0; i < 8 && !(await seen()); i += 1) {
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(250);
  }
  check(results, 'a long read-only description scrolls with the keyboard', !before && (await seen()));
} catch (e) {
  check(results, 'unsaved run', false, e.message.split('\n')[0]);
  await shot(page, 'unsaved-failure').catch(() => {});
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
// The 409s are the conflicts this test makes on purpose.
report(results, problems.filter((p) => !p.startsWith('409 PATCH')));
process.exit();
