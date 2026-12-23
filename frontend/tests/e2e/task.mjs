// The task panel: mentions in both languages, the due-date shortcuts, the checklist by keyboard and by paste, the way
// to the next task and back to the board, and a conflict decided either way.
import { playwright, openPage, shot, check, report, call, makeAll, holdEvents, BASE } from './lib.mjs';

const pw = await playwright();
const results = [];
const owner = await openPage(pw, { viewport: { width: 1440, height: 900 } });
const { browser, context, page, problems } = owner;
page.setDefaultTimeout(10000);
const hold = await holdEvents(page);
const live = (p = page) => p.getByText('Live', { exact: true }).waitFor();
const panel = page.getByTestId('task-panel');
const comment = page.getByRole('textbox', { name: 'Write a comment' });
const AT = /@\[[0-9a-f-]{36}\]/;

/** Waits until the saved task or its comments satisfy the question, and returns them. */
async function saved(id, question) {
  for (let i = 0; i < 60; i += 1) {
    const detail = await call(page, 'GET', `/tasks/${id}`);
    if (question(detail)) return detail;
    await page.waitForTimeout(100);
  }
  return call(page, 'GET', `/tasks/${id}`);
}
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

try {
  const { ws, url, list, tasks } = await makeAll(page, ['Water the plants', 'Paint the door', 'Pack the van']);
  const invite = (await call(page, 'POST', `/workspaces/${ws}/invites`, { role: 'member' })).invite.token;
  const other = await openPage(pw, { ctx: owner });
  await other.page.goto('/sign-in');
  await call(other.page, 'POST', '/auth/register', { name: 'أحمد الخطيب', email: `ahmed-${Date.now().toString(36)}@example.com`, password: 'correct horse 42' });
  await call(other.page, 'POST', '/invites/join', { token: invite });
  const ahmed = (await call(page, 'GET', `/workspaces/${ws}`)).members.find((m) => m.name === 'أحمد الخطيب').userId;
  let id = tasks[0];

  // ----- A new task shows only what is chosen -----
  await page.goto(url);
  await live();
  const slip = page.getByRole('button', { name: /^Task \d+: Water the plants$/ });
  await slip.focus();
  await page.keyboard.press('Enter');
  const byEnter = await panel.waitFor({ timeout: 4000 }).then(() => true, () => false);
  check(results, 'Enter on a task opens it', byEnter);
  if (!byEnter) {
    // Let go of whatever Enter did instead, and go on with the panel itself.
    await page.keyboard.press('Escape');
    await slip.click();
  }
  await page.locator('h2#task-title').waitFor();
  const rows = await panel.getByRole('region', { name: 'Details' }).innerText();
  check(results, 'a new task has no empty rows, only the Add row', !/Nobody|No date|No priority|No labels/.test(rows) && /Add/.test(rows), rows.replace(/\s+/g, ' '));
  check(results, 'the panel is 560 px wide beside the board', (await panel.boundingBox()).width === 560);
  await page.waitForTimeout(300); // the panel's 180 ms
  await shot(page, 'task-new');

  // ----- Due date -----
  await panel.getByRole('button', { name: 'Add due date' }).click();
  await page.getByRole('button', { name: /^Tomorrow/ }).click();
  let detail = await saved(id, (d) => d.task.dueOn === day(1));
  check(results, '“Tomorrow” sets the due date', detail.task.dueOn === day(1), detail.task.dueOn);
  await panel.getByRole('button', { name: /^Due .*Select to change/ }).click();
  await page.getByRole('button', { name: /^Next week/ }).click();
  detail = await saved(id, (d) => d.task.dueOn !== day(1));
  const weekday = new Date(`${detail.task.dueOn}T00:00:00Z`).getUTCDay();
  // An en-US browser begins its week on Sunday.
  check(results, '“Next week” is the first day of the next week for this reader', weekday === 0 && detail.task.dueOn > day(0) && detail.task.dueOn <= day(7), `${detail.task.dueOn}, weekday ${weekday}`);
  await panel.getByRole('button', { name: /^Due .*Select to change/ }).press('Enter');
  // The menu opens on its first choice.
  await page.waitForFunction(() => document.activeElement?.textContent?.startsWith('Today'));
  await page.keyboard.press('Enter');
  detail = await saved(id, (d) => d.task.dueOn === day(0));
  check(results, '“Today” can be chosen with the keyboard alone', detail.task.dueOn === day(0), detail.task.dueOn);
  await panel.getByRole('button', { name: 'Clear date' }).click();
  detail = await saved(id, (d) => d.task.dueOn === null);
  check(results, 'the date can be cleared', detail.task.dueOn === null);

  // ----- Priority and people by typing -----
  await panel.getByRole('button', { name: 'Add priority' }).press('Enter');
  await page.getByRole('combobox', { name: 'Search priorities' }).fill('urg');
  await page.keyboard.press('Enter');
  detail = await saved(id, (d) => d.task.priority === 'urgent');
  check(results, 'a priority is chosen by typing and Enter', detail.task.priority === 'urgent');
  await panel.getByRole('button', { name: 'Add people' }).press('Enter');
  await page.getByRole('combobox', { name: 'Search people' }).fill('احمد');
  await page.keyboard.press('Enter');
  detail = await saved(id, (d) => d.task.assigneeIds.includes(ahmed));
  check(results, 'a person is found without the hamza and assigned with Enter', detail.task.assigneeIds.join() === ahmed);
  await page.keyboard.press('Escape');
  check(results, 'Escape closes the picker and leaves the task open', (await panel.isVisible()) && !(await page.getByRole('combobox', { name: 'Search people' }).isVisible()));

  // ----- Mention in a comment, by keyboard -----
  await comment.click();
  await comment.pressSequentially('Please see this @أح');
  const offered = page.getByRole('listbox', { name: 'People to mention' });
  await offered.waitFor();
  check(results, 'typing @ offers the members', (await offered.getByRole('option').allInnerTexts()).join().includes('أحمد الخطيب'));
  await shot(page, 'task-mention');
  await page.keyboard.press('Enter');
  check(results, 'the field shows the name, not the id', (await comment.inputValue()) === 'Please see this @أحمد الخطيب ', await comment.inputValue());
  await page.keyboard.type('soon https://example.com/plan.');
  await page.keyboard.press('Control+Enter');
  detail = await saved(id, (d) => d.comments.length === 1);
  check(results, 'Ctrl+Enter posts, and the mention is stored with the id', detail.comments[0]?.body === `Please see this @[${ahmed}] soon https://example.com/plan.`, detail.comments[0]?.body);
  const posted = panel.getByRole('listitem').filter({ hasText: 'Please see this' });
  await posted.waitFor();
  const link = posted.getByRole('link');
  check(results, 'the comment shows the name and a safe link', (await posted.innerText()).includes('@أحمد الخطيب') && (await link.getAttribute('href')) === 'https://example.com/plan' && /noopener/.test(await link.getAttribute('rel')));

  // ----- Deleting a comment asks first, by keyboard -----
  await comment.fill('Never mind');
  await comment.press('Control+Enter');
  const extra = panel.getByRole('listitem').filter({ hasText: 'Never mind' });
  const remove = extra.getByRole('button', { name: /^Delete/ }).first();
  await remove.press('Enter');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check(results, 'Escape keeps the comment and the focus, and the task stays open', (await panel.isVisible()) && (await remove.evaluate((el) => el === document.activeElement)));
  await remove.press('Enter');
  await extra.getByRole('group').getByRole('button', { name: 'Delete', exact: true }).press('Enter');
  detail = await saved(id, (d) => d.comments.length === 1);
  check(results, 'a comment of one’s own is deleted after being asked', detail.comments.length === 1);

  // ----- Mention in the description, by touch of the list, with the caret after it -----
  const description = panel.getByRole('textbox', { name: 'Description' });
  await description.click();
  await description.pressSequentially('Owner: @');
  await page.getByRole('option', { name: /أحمد/ }).click();
  await page.keyboard.type('(prints)');
  await description.blur();
  detail = await saved(id, (d) => AT.test(d.task.description));
  check(results, 'a description keeps the mention', detail.task.description === `Owner: @[${ahmed}] (prints)`, detail.task.description);
  await panel.getByRole('button', { name: 'Edit description' }).click();
  await description.press('End');
  await description.press('Home');
  for (let i = 0; i < 'Owner: @أحمد الخطيب'.length; i += 1) await description.press('ArrowRight');
  await description.press('Backspace');
  check(results, 'one Backspace takes away a whole mention', (await description.inputValue()) === 'Owner:  (prints)', await description.inputValue());
  await description.press('Control+z').catch(() => {});
  await description.fill('Owner: nobody');

  // ----- Checklist -----
  // Straight from the description, as a person goes: saving it must not move the button from under the pointer.
  await panel.getByRole('button', { name: 'Add checklist' }).click();
  const add = panel.getByRole('textbox', { name: 'Add a checklist item' });
  for (const text of ['One', 'Two']) {
    await add.fill(text);
    await add.press('Enter');
  }
  await add.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('text/plain', '- Three\n[x] Four\n');
    const paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    // Firefox makes such an event with an empty clipboard of its own, whatever it is given.
    if (!paste.clipboardData.getData('text/plain')) Object.defineProperty(paste, 'clipboardData', { value: data });
    el.dispatchEvent(paste);
  });
  detail = await saved(id, (d) => d.task.checklist.length === 4);
  const items = () => detail.task.checklist.map((c) => `${c.text}${c.done ? '*' : ''}`).join();
  check(results, 'items are added with Enter and by pasting lines', items() === 'One,Two,Three,Four*', items());
  const grip = panel.getByRole('button', { name: 'Move “Four”', exact: true });
  await grip.focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(150);
  await page.keyboard.press('Space');
  detail = await saved(id, (d) => d.task.checklist[1]?.text === 'Four');
  check(results, 'an item is moved with the keyboard', items() === 'One,Four*,Two,Three', items());
  await panel.getByRole('checkbox', { name: 'Not done: One' }).press('Space');
  detail = await saved(id, (d) => d.task.checklist[0]?.done);
  check(results, 'an item is ticked with the keyboard', detail.task.checklist[0].done);
  await panel.getByRole('button', { name: 'Two', exact: true }).press('Enter');
  await panel.getByRole('textbox', { name: 'Item text' }).fill('Two, reworded');
  await page.keyboard.press('Enter');
  detail = await saved(id, (d) => d.task.checklist.some((c) => c.text === 'Two, reworded'));
  check(results, 'an item can be reworded', detail.task.checklist.some((c) => c.text === 'Two, reworded'));
  await shot(page, 'task-full');

  // A failed addition keeps the words in the field.
  let broken = true;
  await page.route(/\/api\/tasks\//, (r) => (broken && r.request().method() === 'PATCH' ? r.abort() : r.continue()));
  await add.fill('Not through yet');
  await add.press('Enter');
  await panel.getByRole('button', { name: 'Try again' }).waitFor();
  check(results, 'an item that failed to save is back in its field', (await add.inputValue()) === 'Not through yet');
  broken = false;
  await panel.getByRole('button', { name: 'Try again' }).click();
  detail = await saved(id, (d) => d.task.checklist.some((c) => c.text === 'Not through yet'));
  check(results, '“Try again” adds it', detail.task.checklist.filter((c) => c.text === 'Not through yet').length === 1 && (await add.inputValue()) === '');
  await page.unroute(/\/api\/tasks\//);

  // ----- A comment that isn't posted stays, and moving between tasks keeps the focus -----
  await comment.fill('Half a thought');
  await panel.getByRole('button', { name: 'Next task' }).press('Enter');
  await page.locator('h2#task-title', { hasText: 'Paint the door' }).waitFor();
  // The title is drawn a moment before the panel takes the focus. Playwright's WebKit can act within that moment, as no
  // hand can, and a key pressed then still reaches the panel that is going.
  const onNext = await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Next task', null, { timeout: 3000 }).then(() => true, () => false);
  check(results, 'the next task opens and the focus stays on the button', onNext);
  await panel.getByRole('button', { name: 'Previous task' }).click();
  await page.locator('h2#task-title', { hasText: 'Water the plants' }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'task-title'); // this is the first task, so there is no “previous” to stay on
  check(results, 'an unposted comment is still there', (await comment.inputValue()) === 'Half a thought');
  await page.locator('h2#task-title').focus();
  await page.keyboard.press('j');
  await page.locator('h2#task-title', { hasText: 'Paint the door' }).waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => /Paint the door/.test(document.activeElement?.getAttribute('aria-label') ?? '')).then(
    () => check(results, 'closing puts the focus on the task on the board', true),
    async () => check(results, 'closing puts the focus on the task on the board', false, await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))),
  );

  // Closing keeps the view it was opened from.
  await page.goto(`${url}/list/t/${tasks[1]}`);
  await panel.getByRole('button', { name: 'Close task' }).click();
  await panel.waitFor({ state: 'hidden' });
  check(results, 'closing from the list view stays in the list view', /\/list$/.test(new URL(page.url()).pathname), page.url());

  // ----- A conflict, decided either way -----
  id = tasks[2];
  await page.goto(`${url}/t/${id}`);
  await live();
  await page.locator('h2#task-title').waitFor();
  const conflict = page.getByRole('alert').filter({ hasText: 'changed while you were editing' });
  const title = panel.getByRole('textbox', { name: 'Task title' });
  const clash = async (theirs, mine) => {
    const { task } = await call(page, 'GET', `/tasks/${id}`);
    hold.on = true;
    await panel.getByRole('button', { name: /^Title:/ }).click();
    await title.fill(mine);
    // Their change comes while this one is being typed. (Typing first: the page may still be fetching the task again after
    // the last decision, and would then show theirs before a key was pressed, which leaves nothing to decide.)
    await call(page, 'PATCH', `/tasks/${id}`, { version: task.version, title: theirs });
    await title.press('Enter');
    await conflict.waitFor();
    hold.on = false;
  };
  await clash('Pack the van on Friday', 'Pack the lorry');
  const marked = await conflict.locator('mark').allInnerTexts();
  check(results, 'a conflict marks what differs', marked.join(' ').includes('lorry') && marked.join(' ').includes('Friday'), marked.join(' | '));
  const sides = await conflict.locator('section').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  check(results, 'the two versions stand side by side where there is room', sides.length === 2 && sides[0] === sides[1]);
  await shot(page, 'task-conflict');
  await page.getByRole('button', { name: 'Keep my changes' }).click();
  await conflict.waitFor({ state: 'hidden' });
  detail = await saved(id, (d) => d.task.title === 'Pack the lorry');
  check(results, 'keeping mine saves mine', detail.task.title === 'Pack the lorry');
  await clash('Theirs this time', 'Mine this time');
  await page.getByRole('button', { name: 'Use current version' }).click();
  await conflict.waitFor({ state: 'hidden' });
  await page.locator('h2#task-title', { hasText: 'Theirs this time' }).waitFor();
  check(results, 'taking the current one shows theirs', (await call(page, 'GET', `/tasks/${id}`)).task.title === 'Theirs this time');

  // ----- Archive with Undo, a missing task, and a finished list -----
  await panel.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: /^Task \d+: Theirs this time$/ }).waitFor();
  check(results, 'archiving can be undone', true);
  await page.goto(`${url}/t/00000000-0000-4000-8000-000000000000`);
  await page.getByText('This task isn’t here').waitFor();
  check(results, 'a missing task says so plainly', true);
  await call(page, 'PATCH', `/lists/${list}`, { finished: true });
  const { task } = await call(page, 'GET', `/tasks/${tasks[1]}`);
  await call(page, 'PATCH', `/tasks/${tasks[1]}`, { version: task.version, dueOn: day(-3) });
  await page.goto(`${url}/t/${tasks[1]}`);
  await panel.getByRole('button', { name: /^Due / }).waitFor();
  check(results, 'nothing is overdue in a list for finished work', !/Overdue/.test(await panel.innerText()));
  await call(page, 'PATCH', `/lists/${list}`, { finished: false });
  await panel.getByText('Overdue').waitFor();
  check(results, 'and is late again when the list is an ordinary one', true);

  // ----- Arabic: mention from the @ button, right to left -----
  const arabic = await browser.newContext({ viewport: { width: 1440, height: 900 }, baseURL: BASE, locale: 'ar', colorScheme: 'dark', storageState: await context.storageState() });
  await arabic.addCookies([{ name: 'tickln-lang', value: 'ar', url: BASE }]);
  const ar = await arabic.newPage();
  ar.setDefaultTimeout(10000);
  ar.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await ar.goto(`${url}/t/${tasks[0]}`);
  const box = ar.getByRole('textbox', { name: 'كتابة تعليق' });
  await box.fill('شكرًا');
  await ar.getByRole('button', { name: 'الإشارة إلى شخص' }).click();
  const list_ = ar.getByRole('listbox', { name: 'أشخاص يمكن الإشارة إليهم' });
  await list_.waitFor();
  const where = await ar.evaluate(() => ({ dir: document.documentElement.dir, panel: document.querySelector('[data-testid="task-panel"]').getBoundingClientRect().left }));
  check(results, 'in Arabic the panel is on the left', where.dir === 'rtl' && where.panel === 0, JSON.stringify(where));
  await shot(ar, 'task-mention-arabic-dark');
  await ar.getByRole('option', { name: /أحمد/ }).click();
  await ar.getByRole('button', { name: 'نشر التعليق' }).click();
  detail = await saved(tasks[0], (d) => d.comments.length === 2);
  check(results, 'an Arabic comment stores the mention', detail.comments[1]?.body === `شكرًا @[${ahmed}] `.trim(), detail.comments[1]?.body);
  await ar.getByRole('listitem').filter({ hasText: 'شكرًا' }).getByText('@أحمد الخطيب').waitFor();
  check(results, 'and shows the name', true);
  await arabic.close();

  // ----- Somebody who has left is still named -----
  await call(page, 'DELETE', `/workspaces/${ws}/members/${ahmed}`);
  await page.goto(`${url}/t/${tasks[0]}`);
  const old = panel.getByRole('listitem').filter({ hasText: 'Please see this' });
  await old.waitFor();
  // Former members' names come with the workspace, which can arrive after the task.
  await old.getByText('أحمد الخطيب').first().waitFor({ timeout: 5000 }).catch(() => {});
  check(results, 'a mention of a former member still shows the name', (await old.innerText()).includes('@أحمد الخطيب'), await old.innerText());

  // ----- A viewer reads and changes nothing -----
  const viewerInvite = (await call(page, 'POST', `/workspaces/${ws}/invites`, { role: 'viewer' })).invite.token;
  const viewer = await openPage(pw, { ctx: owner, viewport: { width: 1024, height: 768 } });
  await viewer.page.goto('/sign-in');
  await call(viewer.page, 'POST', '/auth/register', { name: 'Vera Viewer', email: `vera-${Date.now().toString(36)}@example.com`, password: 'correct horse 42' });
  await call(viewer.page, 'POST', '/invites/join', { token: viewerInvite });
  await viewer.page.goto(`${url}/t/${tasks[0]}`);
  const read = viewer.page.getByTestId('task-panel');
  await read.getByText('Please see this').waitFor();
  const controls = {
    text: await read.getByRole('textbox').count(),
    select: await read.locator('select').count(),
    add: await read.getByRole('button', { name: /^Add |^Edit|Archive|Delete|^Move |^Remove |Select to|Clear date/ }).count(),
    boxes: await read.getByRole('checkbox').count(),
  };
  check(results, 'a viewer has no fields or editing buttons', controls.text === 0 && controls.select === 0 && controls.add === 0 && controls.boxes === 0, JSON.stringify(controls));
  check(results, 'a viewer still sees which items are done', (await read.getByRole('img', { name: 'Done', exact: true }).count()) === 2 && (await read.getByRole('img', { name: 'Not done', exact: true }).count()) === 3);
  check(results, 'and is told so', (await read.getByText('Read only').count()) === 1);
  await shot(viewer.page, 'task-viewer');
  await viewer.context.close();
} catch (e) {
  check(results, 'task run', false, e.message.split('\n').slice(0, 3).join(' '));
  await shot(page, 'task-failure').catch(() => {});
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
// The 409s are the conflicts this test makes on purpose; the 404 is the missing task.
report(results, problems.filter((p) => !p.startsWith('409 PATCH') && !/404 GET .*00000000-0000/.test(p)));
process.exit();
