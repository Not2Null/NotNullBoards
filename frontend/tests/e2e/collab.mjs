// Two people on one board: invite, presence, live changes in both directions, and offline recovery with catch-up.
import { playwright, openPage, shot, check, report, BASE, registerNew, makeBoard, addList, addTask } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const alice = await openPage(pw);
const ben = await openPage(pw);
const problems = [...alice.problems, ...ben.problems];
const A = alice.page;
const B = ben.page;

try {
  // Alice creates the workspace, board, lists and a task.
  await registerNew(A, 'Alice Owner', `a${tag}`);
  await makeBoard(A, `Studio ${tag}`, 'Launch');
  await addList(A, 'To do');
  await addList(A, 'Done');
  await addTask(A, 'To do', 'Ship the lamp');
  const boardUrl = A.url();
  check(results, 'alice has a live board with a task', true, boardUrl);

  // Alice creates an invite link in workspace settings.
  await A.getByRole('link', { name: 'Workspace settings' }).click();
  await A.getByRole('button', { name: 'Create invite link' }).click();
  const inviteField = A.getByLabel('Invite link');
  await inviteField.waitFor({ timeout: 10000 });
  const inviteUrl = await inviteField.inputValue();
  check(results, 'invite link is created', /\/invite\//.test(inviteUrl), inviteUrl.replace(/\/invite\/.*/, '/invite/…'));
  await shot(A, 'collab-settings-invite');

  // Ben opens the link while signed out, creates an account, and joins.
  await B.goto(inviteUrl.replace(/^https?:\/\/[^/]+/, BASE));
  await B.getByText(/Join Studio/).first().waitFor({ timeout: 15000 });
  await shot(B, 'collab-invite-signed-out');
  check(results, 'invite shows the workspace while signed out', true);
  await B.getByRole('link', { name: 'Create one' }).click();
  // Fill the form on the page the link opened, so the return address (next) is kept.
  await B.getByLabel('Your name').fill('Ben Member');
  await B.getByLabel('Email').fill(`qa-b${tag}@example.com`);
  await B.getByLabel('Password').fill('correct horse 42');
  await B.getByRole('button', { name: 'Create account' }).click();
  await B.waitForURL(/\/invite\/|\/w\//, { timeout: 15000 });
  if (B.url().includes('/invite/')) {
    await B.getByRole('button', { name: /^Join/ }).click();
  }
  await B.waitForURL(/\/w\/[^/]+/, { timeout: 15000 });
  check(results, 'after registering, Ben joins and lands in the workspace', true);

  // Both open the board.
  await B.goto(boardUrl.replace(/^https?:\/\/[^/]+/, BASE));
  await B.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await A.goto(boardUrl);
  await A.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await A.getByText('Ship the lamp', { exact: true }).first().waitFor({ timeout: 10000 });
  await A.getByText(/Ben Member here/).waitFor({ timeout: 15000 });
  check(results, 'each sees the other as present', true);

  // Alice adds a task; Ben sees it without reloading.
  await addTask(A, 'To do', 'Fresh from Alice');
  await B.getByText('Fresh from Alice', { exact: true }).waitFor({ timeout: 8000 });
  check(results, 'Alice’s new task appears on Ben’s board live', true);

  // Ben renames a task; Alice sees it.
  await B.getByText('Ship the lamp', { exact: true }).click();
  await B.getByRole('button', { name: /^Title:/ }).click();
  await B.getByLabel('Task title').fill('Ship the lamp today');
  await B.getByLabel('Task title').press('Enter');
  await B.locator('#task-title', { hasText: 'Ship the lamp today' }).waitFor({ timeout: 8000 });
  await A.getByText('Ship the lamp today', { exact: true }).waitFor({ timeout: 8000 });
  check(results, 'Ben’s rename appears on Alice’s board live', true);
  await shot(A, 'collab-alice-after-rename');
  await B.keyboard.press('Escape');

  // Alice goes offline; Ben adds a task; Alice comes back and catches up.
  await A.context().setOffline(true);
  await A.getByRole('status').filter({ hasText: /Offline|Connecting/ }).waitFor({ timeout: 15000 }).then(
    () => check(results, 'offline shows a quiet status', true),
    () => check(results, 'offline shows a quiet status', false, 'no status shown'),
  );
  await shot(A, 'collab-offline');
  await addTask(B, 'Done', 'Added while Alice was away');
  await A.context().setOffline(false);
  await A.getByText('Added while Alice was away', { exact: true }).waitFor({ timeout: 20000 }).then(
    () => check(results, 'back online, Alice catches up with what she missed', true),
    () => check(results, 'back online, Alice catches up with what she missed', false, 'missing after reconnect'),
  );
  await A.getByText('Live', { exact: true }).waitFor({ timeout: 15000 }).then(
    () => check(results, 'status returns to live', true),
    () => check(results, 'status returns to live', false),
  );
  await shot(A, 'collab-after-reconnect');
  await shot(B, 'collab-ben-board');
} catch (e) {
  check(results, 'collaboration run', false, e.message.split('\n')[0]);
  await shot(A, 'collab-failure-alice').catch(() => {});
  await shot(B, 'collab-failure-ben').catch(() => {});
} finally {
  await alice.browser.close();
  await ben.browser.close();
}
report(results, problems);
