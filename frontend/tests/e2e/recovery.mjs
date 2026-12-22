// Things that go wrong between the browser and the server: slow saves, a lost event while changing boards, a session ended elsewhere.
import { playwright, openPage, shot, check, report, registerNew, makeBoard, addList, addTask } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const { browser, context, page: A, problems } = await openPage(pw);
const B = await context.newPage(); // the same person in a second tab
const passes = (label, promise) => promise.then(() => check(results, label, true), (e) => check(results, label, false, e.message.split('\n')[0]));
const post = (page, path, body = {}) =>
  page.evaluate(async ([p, b]) => {
    const r = await fetch(`/api${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return r.status === 204 ? null : r.json();
  }, [path, body]);

let loseNextEvent = false;
await A.routeWebSocket(/socket\.io/, (ws) => {
  const server = ws.connectToServer();
  ws.onMessage((m) => server.send(m));
  server.onMessage((m) => {
    if (loseNextEvent && String(m).startsWith('42["event"')) return void (loseNextEvent = false);
    ws.send(m);
  });
});

try {
  await registerNew(A, 'Rana Recovery', `r${tag}`);
  await makeBoard(A, `Recovery ${tag}`, 'First');
  await addList(A, 'To do');
  await addTask(A, 'To do', 'Pack the boxes');
  const first = A.url();
  const [, workspaceId, firstId] = /\/w\/([^/]+)\/b\/([^/?]+)/.exec(first);

  const saves = [];
  A.on('response', (r) => r.request().method() === 'PATCH' && saves.push(r.status()));
  // Three quick ticks while every save takes a while.
  await A.getByRole('button', { name: /^Task \d+: Pack the boxes$/ }).click();
  await A.getByRole('button', { name: 'Add checklist' }).click();
  for (const item of ['Tape', 'Labels', 'Boxes']) {
    await A.getByLabel('Add a checklist item').fill(item);
    await A.getByLabel('Add a checklist item').press('Enter');
    await A.getByRole('checkbox', { name: `Not done: ${item}` }).waitFor();
  }
  await A.route(/\/api\/tasks\//, async (route) => {
    if (route.request().method() === 'PATCH') await new Promise((r) => setTimeout(r, 400));
    await route.continue();
  });
  for (const item of ['Tape', 'Labels', 'Boxes']) await A.getByRole('checkbox', { name: `Not done: ${item}` }).click();
  while (saves.length < 6) await A.waitForTimeout(100);
  check(results, 'quick ticks don’t conflict with each other', saves.every((s) => s === 200), saves.join(' '));
  await A.reload();
  await passes('all three ticks are saved', A.getByText('3 of 3 done').waitFor({ timeout: 10000 }));
  await A.unroute(/\/api\/tasks\//);
  await A.getByRole('button', { name: 'Close task' }).click();
  await shot(A, 'recovery-ticks');

  // The first board loses an event, asks for it, and the answer is slow. Meanwhile the person opens another board.
  await B.goto(first);
  const second = (await post(B, `/workspaces/${workspaceId}/boards`, { name: 'Second' })).board.id;
  const inbox = (await post(B, `/boards/${second}/lists`, { name: 'Inbox' })).list.id;
  const start = (await post(B, `/boards/${firstId}/lists`, { name: 'Later' })).list.id;
  await A.getByText('Later', { exact: true }).first().waitFor({ timeout: 10000 });
  let asked;
  const asking = new Promise((r) => (asked = r));
  await A.route(new RegExp(`/api/boards/${firstId}\\?since=`), async (route) => {
    asked();
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue().catch(() => {});
  });
  loseNextEvent = true;
  await post(B, `/lists/${start}/tasks`, { title: 'Lost on the way' });
  await post(B, `/lists/${start}/tasks`, { title: 'Shows the gap' });
  await asking;
  await A.getByRole('link', { name: 'Second' }).first().click();
  await A.getByText('Inbox', { exact: true }).first().waitFor({ timeout: 10000 });
  await A.waitForTimeout(3000);
  await post(B, `/lists/${inbox}/tasks`, { title: 'Still live here' });
  await passes('the second board stays live after leaving in the middle of a catch-up', A.getByText('Still live here', { exact: true }).waitFor({ timeout: 5000 }));
  await A.unrouteAll({ behavior: 'ignoreErrors' });
  await A.getByRole('link', { name: 'First' }).first().click();
  await passes('the first board has both tasks again', Promise.all(['Lost on the way', 'Shows the gap'].map((t) => A.getByText(t, { exact: true }).waitFor({ timeout: 8000 }))));

  // Signing out in one tab ends the other one too.
  await post(B, '/auth/logout');
  await passes('signing out in one tab asks the other tab to sign in', A.waitForURL(/sign-in/, { timeout: 12000 }));
  await shot(A, 'recovery-signed-out');
} catch (e) {
  check(results, 'recovery run', false, e.message.split('\n')[0]);
  await shot(A, 'recovery-failure').catch(() => {});
} finally {
  // Closing can hang for half a minute while a socket is being watched; the end of the process closes Chrome anyway.
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
report(results, problems);
process.exit();
