// Who may see what: the next person on the same tab, somebody removed while offline, open invite links, and a server that doesn't answer.
import { playwright, openPage, shot, check, report, call, makeAll } from './lib.mjs';

const pw = await playwright();
const results = [];
const one = await openPage(pw);
const { browser, context, page, problems } = one;
const two = await openPage(pw, { ctx: { browser } });
for (const p of [page, two.page]) p.setDefaultTimeout(15000);
const live = (p) => p.getByText('Live', { exact: true }).waitFor();
// Offline, as far as Playwright goes, leaves a WebSocket that is already open in place, so news still arrives on it. A browser
// that has really lost its connection gets none: the second person’s socket is closed too, and none opens until they are back.
let away = false;
let socket = null;
await two.page.routeWebSocket(/socket\.io/, (ws) => {
  if (away) return void ws.close();
  socket = ws;
  ws.connectToServer();
});
async function offline(on) {
  away = on;
  await two.context.setOffline(on);
  if (on) await socket?.close();
}
async function signIn(p, email) {
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill('correct horse 42');
  await p.getByRole('button', { name: 'Sign in' }).click();
}

try {
  const [a, b] = await Promise.all([makeAll(page, ['Secret plan']), makeAll(two.page, ['Plain task'])]);

  // Open links can be seen and withdrawn.
  await page.goto(`/w/${a.ws}/settings`);
  const roles = page.getByRole('group', { name: 'Role for the new person' });
await roles.waitFor();
check(results, 'an owner can invite admins, members and viewers', (await roles.getByRole('radio').evaluateAll((o) => o.map((x) => x.value))).sort().join() === 'admin,member,viewer');
await page.getByText('No link is open.', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const withdraw = page.getByRole('button', { name: /^Withdraw the/ });
  await withdraw.waitFor();
  const link = await page.locator('input[readonly]').inputValue();
  await shot(page, 'people-invites');
  await withdraw.click();
  await withdraw.waitFor({ state: 'hidden' });
  const answer = await two.page.evaluate((token) => fetch('/api/invites/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }).then((r) => r.status), link.split('#').pop());
  check(results, 'a withdrawn link no longer works', answer === 404 || answer === 410, String(answer));

  // The second person joins, goes offline, and is removed meanwhile.
  const { invite } = await call(page, 'POST', `/workspaces/${a.ws}/invites`, { role: 'member' });
  await call(two.page, 'POST', '/invites/join', { token: invite.token });
  await two.page.goto(a.url);
  await live(two.page);
  await offline(true);
  await two.page.getByText('Offline. You can read this board', { exact: false }).waitFor();
  const { label } = await call(page, 'POST', `/workspaces/${a.ws}/labels`, { name: 'Urgentish', color: 'red' });
  await call(page, 'PATCH', `/tasks/${a.tasks[0]}`, { version: 1, labelIds: [label.id] });
  await offline(false);
  await two.page.locator('article').getByText('Urgentish').waitFor();
  check(results, 'a label made while offline shows after reconnecting', true);

  await offline(true);
  await two.page.getByText('Offline. You can read this board', { exact: false }).waitFor();
  const members = (await call(page, 'GET', `/workspaces/${a.ws}`)).members;
  await call(page, 'DELETE', `/workspaces/${a.ws}/members/${members.find((m) => m.role === 'member').userId}`);
  await offline(false);
  await two.page.getByText('You’re no longer in', { exact: false }).waitFor();
  await two.page.waitForURL(/\/account/);
  check(results, 'somebody removed while offline is told and leaves the board', (await two.page.getByText('Secret plan').count()) === 0);

  // The server stops answering: nobody is sent to the sign-in page, and the page comes back by itself.
  let down = true;
  await two.page.route(/\/api\//, (r) => (down ? r.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }) : r.continue()));
  await two.page.getByRole('button', { name: 'Sign out' }).last().click();
  await two.page.getByText('You\'re still signed in.', { exact: false }).waitFor();
  check(results, 'a sign-out that failed says so', true);
  await two.page.reload();
  await two.page.getByText('The server can\'t be reached').waitFor();
  check(results, 'a server that is down is not a sign-out', new URL(two.page.url()).pathname === '/account');
  await shot(two.page, 'people-server-down');
  down = false;
  await two.page.getByRole('heading', { name: 'Account', exact: true }).waitFor();
  check(results, 'the page opens by itself when the server is back', true);

  // The session ends in another tab, and somebody else signs in on this one.
  await page.goto(a.url);
  await live(page);
  const tab = await context.newPage();
  await tab.goto('/account');
  await call(tab, 'POST', '/auth/logout');
  await page.waitForURL(/sign-in/);
  await signIn(page, b.email);
  // Signing in leads back to the same address, which the new person may not open.
  await page.getByText('you may no longer have access', { exact: false }).waitFor();
  await page.waitForTimeout(500);
  const seen = [await page.getByText('Secret plan').count(), await page.getByText('Workspace 1', { exact: true }).count()];
  check(results, 'the next person doesn’t see the last person’s board', seen.join() === '0,0', `their task: ${seen[0]}, their workspace: ${seen[1]}`);
  await call(page, 'POST', '/auth/logout');

  // Signing in stays on this site.
  let left = '';
  await context.route(/^https?:\/\/evil\.example/, (r) => ((left = r.request().url()), r.fulfill({ body: 'evil' })));
  await page.goto('/sign-in?next=' + encodeURIComponent('/\\evil.example/login'));
  await signIn(page, a.email);
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
  check(results, 'signing in never leads to another site', !left && page.url().startsWith(new URL(two.page.url()).origin), left || page.url());
} catch (e) {
  check(results, 'people run', false, e.message.split('\n')[0]);
  await shot(page, 'people-failure-1').catch(() => {});
  await shot(two.page, 'people-failure-2').catch(() => {});
} finally {
  await browser.close();
}
// Expected here: the refused link, what the removed person may no longer read, and the 500s this test makes.
report(results, [...problems, ...two.problems].filter((p) => !/^(404|410|403) GET|^404 POST .*\/api\/invites\/preview$|^500 /.test(p)));
