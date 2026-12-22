// A stale edit: one page stops receiving board events, another page renames the task, and the first page edits the same field.
import { playwright, openPage, shot, check, report, registerNew, makeBoard, addList, addTask } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const { browser, context, page: A, problems } = await openPage(pw);
const B = await context.newPage();

let dropEvents = false;
await A.routeWebSocket(/socket\.io/, (ws) => {
  const server = ws.connectToServer();
  ws.onMessage((m) => server.send(m));
  server.onMessage((m) => {
    // Board events are the frames that carry task changes; presence and other frames still arrive.
    if (dropEvents && String(m).startsWith('42["event"')) return;
    ws.send(m);
  });
});

try {
  await registerNew(A, 'Cora Conflict', `c${tag}`);
  await makeBoard(A, `Conflict ${tag}`, 'Launch');
  await addList(A, 'To do');
  await addTask(A, 'To do', 'Ship the lamp');
  const boardUrl = A.url();

  await A.getByRole('button', { name: /^Task \d+: Ship the lamp$/ }).click();
  await A.locator('#task-title').waitFor({ timeout: 10000 });
  dropEvents = true;

  // Second page, same person: renames the task while the first page is not hearing about it.
  await B.goto(boardUrl);
  await B.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await B.getByRole('button', { name: /^Task \d+: Ship the lamp$/ }).click();
  await B.getByRole('button', { name: /^Title:/ }).click();
  await B.getByLabel('Task title').fill('Ship the lamp today');
  await B.getByLabel('Task title').press('Enter');
  await B.locator('#task-title', { hasText: 'Ship the lamp today' }).waitFor({ timeout: 10000 });
  check(results, 'second page renames the task', true);

  // First page edits the same field from its old version.
  await A.getByRole('button', { name: /^Title:/ }).click();
  await A.getByLabel('Task title').fill('Ship the lamp, my wording');
  await A.getByLabel('Task title').press('Enter');
  const alert = A.getByRole('alert').filter({ hasText: 'changed while you were editing' });
  await alert.waitFor({ timeout: 10000 }).then(
    () => check(results, 'stale edit shows what changed', true),
    () => check(results, 'stale edit shows what changed', false, 'no conflict shown'),
  );
  await shot(A, 'conflict-shown');
  const kept = await alert.evaluate((el) => el.textContent ?? '');
  check(results, 'the conflict names the field in words', /the title/.test(kept), kept.replace(/\s+/g, ' ').slice(0, 120));

  // Keep my changes: the edit goes through over theirs.
  await A.getByRole('button', { name: 'Keep my changes' }).click();
  await A.locator('#task-title', { hasText: 'Ship the lamp, my wording' }).waitFor({ timeout: 10000 }).then(
    () => check(results, '“Keep my changes” saves the text', true),
    () => check(results, '“Keep my changes” saves the text', false),
  );

  await alert.waitFor({ state: 'hidden', timeout: 10000 });

  // Second conflict, resolved with “Use current version”.
  dropEvents = true;
  await B.getByRole('button', { name: /^Title:/ }).click();
  await B.getByLabel('Task title').fill('Ship the lamp (Ben)');
  await B.getByLabel('Task title').press('Enter');
  await B.locator('#task-title', { hasText: 'Ship the lamp (Ben)' }).waitFor({ timeout: 10000 });
  await A.getByRole('button', { name: /^Title:/ }).click();
  await A.getByLabel('Task title').fill('Alice again');
  await A.getByLabel('Task title').press('Enter');
  await alert.waitFor({ timeout: 10000 }).then(
    async () => {
      await A.getByRole('button', { name: 'Use current version' }).click();
      await A.locator('#task-title', { hasText: 'Ship the lamp (Ben)' }).waitFor({ timeout: 10000 });
      check(results, '“Use current version” takes the other version', true);
    },
    () => check(results, '“Use current version” takes the other version', false, 'no second conflict'),
  );

  // The other change arrives while the first page is still typing.
  await alert.waitFor({ state: 'hidden', timeout: 10000 });
  dropEvents = false;
  await A.reload();
  await A.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  await A.getByRole('button', { name: /^Title:/ }).click();
  await A.getByLabel('Task title').fill('Typed for a while');
  await B.getByRole('button', { name: /^Title:/ }).click();
  await B.getByLabel('Task title').fill('Changed meanwhile');
  await B.getByLabel('Task title').press('Enter');
  await A.getByRole('button', { name: /^Task \d+: Changed meanwhile$/ }).waitFor({ timeout: 10000 });
  await A.getByLabel('Task title').press('Enter');
  await alert.waitFor({ timeout: 10000 }).then(
    () => check(results, 'a change that arrives while typing is not overwritten silently', true),
    () => check(results, 'a change that arrives while typing is not overwritten silently', false),
  );
} catch (e) {
  check(results, 'conflict run', false, e.message.split('\n')[0]);
  await shot(A, 'conflict-failure').catch(() => {});
} finally {
  // Closing can hang for half a minute while a socket is being watched; the end of the process closes Chrome anyway.
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
// The 409 is the stale edit this test creates on purpose, so it is not a problem here.
report(results, problems.filter((p) => !p.startsWith('409 PATCH')));
process.exit();
