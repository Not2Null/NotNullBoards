// Phone layout (one list at a time, full-screen task, Move to) and the viewer role (no editing controls).
import { playwright, openPage, shot, check, report, BASE, registerNew, makeBoard, addList, addTask } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const phone = await openPage(pw, { viewport: { width: 390, height: 844 }, touch: true });
const problems = [...phone.problems];
const P = phone.page;
const owner = await openPage(pw, { viewport: { width: 1280, height: 860 } });
const viewer = await openPage(pw, { viewport: { width: 1280, height: 860 } });
problems.push(...owner.problems, ...viewer.problems);
const O = owner.page;
const V = viewer.page;

try {
  // Phone: build a board, then use it at phone size.
  await registerNew(P, 'Pia Phone', `ph${tag}`);
  await makeBoard(P, `Mobile ${tag}`, 'Errands');
  await addList(P, 'To do');
  // On a phone the Add list button sits at the end of the swipe row; bring it into view first.
  await P.evaluate(() => document.querySelector('[data-testid="columns"]')?.scrollTo({ left: 99999 }));
  await addList(P, 'Doing');
  await P.evaluate(() => document.querySelector('[data-testid="columns"]')?.scrollTo({ left: 99999 }));
  await addList(P, 'Done');
  await addTask(P, 'To do', 'Pick up parcel');
  await P.reload();
  await P.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await shot(P, 'phone-board');

  await P.getByRole('button', { name: 'Filter', exact: true }).tap();
  const sheet = P.getByRole('dialog', { name: 'Filters' });
  await sheet.getByRole('button', { name: 'Urgent' }).tap();
  const offered = await sheet.getByRole('button', { name: 'Show 0 tasks' }).count();
  await shot(P, 'phone-filters');
  await sheet.getByRole('button', { name: 'Show 0 tasks' }).tap();
  await sheet.waitFor({ state: 'hidden', timeout: 5000 });
  await P.getByRole('button', { name: 'Filter · 1' }).waitFor({ timeout: 5000 });
  const parcel = P.getByRole('button', { name: /^Task \d+: Pick up parcel$/ });
  const hidden = await parcel.count();
  await P.getByRole('button', { name: 'Remove Urgent' }).tap();
  await P.getByRole('button', { name: 'Filter', exact: true }).waitFor({ timeout: 5000 });
  check(results, 'filters open in a sheet that says how many match, and each has a chip that removes it', offered === 1 && hidden === 0 && (await parcel.count()) === 1, `${offered}/${hidden}`);

  const vw = 390;
  // The second list itself: its name is also in the list navigator at the top.
  const doingHead = await P.locator('[data-testid="columns"] section').nth(1).boundingBox();
  check(results, 'phone shows one list at a time (second list starts off screen)', !!doingHead && doingHead.x >= vw - 4, doingHead ? `x=${Math.round(doingHead.x)}` : 'no box');
  const scroller = await P.evaluate(() => {
    const el = [...document.querySelectorAll('*')].find((e) => {
      const cs = getComputedStyle(e);
      return (cs.scrollSnapType || '').includes('x') && e.scrollWidth > e.clientWidth;
    });
    return el ? getComputedStyle(el).scrollSnapType : null;
  });
  check(results, 'lists snap horizontally on phone', !!scroller, scroller ?? 'no snapping container');

  await P.getByRole('button', { name: /^Task \d+: Pick up parcel$/ }).tap();
  const panel = P.locator('#task-title');
  await panel.waitFor({ timeout: 10000 });
  const panelBox = await P.locator('#task-title').evaluate((el) => {
    // The panel is the nearest fixed-position ancestor of the title.
    let n = el;
    while (n && getComputedStyle(n).position !== 'fixed') n = n.parentElement;
    const r = n?.getBoundingClientRect();
    return r ? { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left) } : null;
  });
  const pageWide = await P.evaluate(() => document.documentElement.scrollWidth);
  await shot(P, 'phone-task-panel');
  check(results, 'task opens full screen on phone', panelBox && panelBox.w >= 380 && panelBox.left === 0, panelBox ? `${panelBox.w}x${panelBox.h}` : 'none');
  check(results, 'task panel fits the phone width (no sideways scroll)', pageWide <= 391, `scrollWidth ${pageWide}`);

  const moveTo = P.getByTestId('task-panel').getByRole('combobox', { name: 'List', exact: true });
  await moveTo.selectOption({ label: 'Done' });
  await P.getByRole('link', { name: 'Back to board' }).tap();
  await P.waitForURL((u) => !u.pathname.includes('/t/'), { timeout: 10000 });
  await P.getByRole('button', { name: /^Task \d+: Pick up parcel$/ }).tap();
  await moveTo.waitFor({ timeout: 10000 });
  const nowIn = await moveTo.locator('option:checked').textContent();
  check(results, '“List” on the phone moves the task', nowIn?.trim() === 'Done', nowIn?.trim());

  const backBox = await P.getByRole('link', { name: 'Back to board' }).boundingBox();
  check(results, 'back link meets the 44px touch target', !!backBox && backBox.height >= 44, backBox ? `${Math.round(backBox.width)}x${Math.round(backBox.height)}` : 'none');

  // Viewer: owner invites someone as read-only, then the viewer opens the board.
  await registerNew(O, 'Owen Owner', `ow${tag}`);
  await makeBoard(O, `Shared ${tag}`, 'Readers');
  await addList(O, 'To do');
  await addTask(O, 'To do', 'Read me');
  const boardUrl = O.url();
  await O.getByRole('link', { name: 'Workspace settings' }).click();
  await O.getByRole('radio', { name: /^Viewer/ }).check();
  await O.getByRole('button', { name: 'Create invite link' }).click();
  const link = await O.getByLabel('Invite link').inputValue();
  await V.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
  await V.getByText(/Join Shared/).first().waitFor({ timeout: 15000 });
  await V.getByRole('link', { name: 'Create one' }).click();
  await V.getByLabel('Your name').fill('Vera Viewer');
  await V.getByLabel('Email').fill(`qa-v${tag}@example.com`);
  await V.getByLabel('Password').fill('correct horse 42');
  await V.getByRole('button', { name: 'Create account' }).click();
  await V.waitForURL(/\/invite\/|\/w\//, { timeout: 15000 });
  if (V.url().includes('/invite/')) await V.getByRole('button', { name: /^Join/ }).click();
  await V.waitForURL(/\/w\/[^/]+/, { timeout: 15000 });
  await V.goto(boardUrl.replace(/^https?:\/\/[^/]+/, BASE));
  await V.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await V.getByText('Read me', { exact: true }).waitFor({ timeout: 10000 });
  await shot(V, 'viewer-board');
  check(results, 'viewer sees the board', true);

  const newTaskButtons = await V.getByRole('button', { name: 'Add task' }).count();
  const quickAdds = await V.getByPlaceholder('+ Add a task').count();
  const addListButtons = await V.getByRole('button', { name: 'Add list' }).count();
  const moveButtons = await V.getByRole('button', { name: /^Move / }).count();
  const saysSo = await V.getByText('Read only', { exact: true }).count();
  check(results, 'viewer has no Add task, Add a task, Add list or Move to controls', newTaskButtons === 0 && quickAdds === 0 && addListButtons === 0 && moveButtons === 0, `${newTaskButtons}/${quickAdds}/${addListButtons}/${moveButtons}`);
  check(results, 'the board says it is read only', saysSo === 1, String(saysSo));
  // Read-only slips are articles (no drag role), named the same way.
  const roleDesc = await V.getByRole('article', { name: /^Task \d+: Read me$/ }).getAttribute('aria-roledescription');
  check(results, 'viewer cannot drag tasks', roleDesc === 'task', roleDesc ?? '');
  await V.getByText('Read me', { exact: true }).click();
  await V.locator('#task-title').waitFor({ timeout: 10000 });
  const editable = await V.getByRole('button', { name: /^Title:/ }).count();
  const archive = await V.getByRole('button', { name: 'Archive' }).count();
  const post = await V.getByRole('button', { name: 'Post comment' }).count();
  check(results, 'viewer’s task panel is read only', editable === 0 && archive === 0 && post === 0, `${editable}/${archive}/${post}`);
  await shot(V, 'viewer-task-panel');
} catch (e) {
  check(results, 'phone and viewer run', false, e.message.split('\n')[0]);
  await shot(P, 'phone-failure').catch(() => {});
  await shot(V, 'viewer-failure').catch(() => {});
} finally {
  await phone.browser.close();
  await owner.browser.close();
  await viewer.browser.close();
}
report(results, problems);
