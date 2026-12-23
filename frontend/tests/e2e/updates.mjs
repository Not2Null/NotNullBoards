// “Updates” between two people: what one does shows up for the other without a reload, the unread number is in the
// sidebar and in the page's title, a mention reads as a name, and marking read clears them.
import { BASE, call, check, makeAll, openPage, playwright, report, shot, saved } from './lib.mjs';

const pw = await playwright();
const results = [];
const alice = await openPage(pw);
const ben = await openPage(pw, { ctx: alice });
const A = alice.page;
const B = ben.page;

const a = await makeAll(A, ['Draft the brief', 'Order chairs']);
const { invite } = await call(A, 'POST', `/workspaces/${a.ws}/invites`, { role: 'member' });
await B.goto(`${BASE}/sign-in`);
await call(B, 'POST', '/auth/register', { name: 'Ben Okafor', email: `ben-${Date.now().toString(36)}@example.com`, password: 'correct horse 42' });
await call(B, 'POST', '/invites/join', { token: invite.token });
const benId = (await call(B, 'GET', '/me')).user.id;

await B.goto(`${BASE}/updates`);
await B.getByRole('heading', { name: 'You’re all caught up' }).waitFor({ timeout: 10000 });
check(results, 'with nothing new the page says so', true);
await shot(B, 'updates-empty');
// The socket joins a moment after the page does.
await B.waitForTimeout(1000);

const give = async (id) => {
  const { task } = await call(A, 'GET', `/tasks/${id}`);
  await call(A, 'PATCH', `/tasks/${id}`, { version: task.version, assigneeIds: [benId] });
};
await give(a.tasks[0]);
await B.getByRole('link', { name: 'Draft the brief' }).waitFor({ timeout: 10000 });
check(results, 'an assignment arrives without a reload', (await B.getByText('Person 1 assigned this to you').count()) === 1);

await call(A, 'POST', `/tasks/${a.tasks[0]}/comments`, { body: `@[${benId}] can you start on Monday?` });
await give(a.tasks[1]);
await B.getByRole('link', { name: 'Order chairs' }).waitFor({ timeout: 10000 });
await B.getByText('mentioned you in a comment').waitFor({ timeout: 10000 });
check(results, 'a mention reads as a name, not an id', (await B.getByText('@Ben Okafor').count()) > 0 && (await B.getByText(benId).count()) === 0);
const sidebar = B.getByRole('navigation', { name: 'Your work' });
await sidebar.getByRole('link', { name: /Updates.*3 unread/ }).waitFor({ timeout: 10000 });
check(results, 'the sidebar counts what is unread', true);
await B.waitForFunction(() => document.title.startsWith('(3) '), null, { timeout: 5000 });
check(results, 'and so does the title of the page', true, await B.title());
check(results, 'updates are grouped by task', (await B.getByRole('main').getByRole('heading', { level: 2 }).count()) === 2);
await shot(B, 'updates-unread');

await B.getByRole('button', { name: 'Mark updates of “Draft the brief” as read' }).click();
await sidebar.getByRole('link', { name: /Updates.*1 unread/ }).waitFor({ timeout: 10000 });
check(results, 'one task can be marked read', true);
const allRead = saved(B, '/updates');
await B.getByRole('button', { name: 'Mark all read' }).click();
await B.waitForFunction(() => !/^\(/.test(document.title), null, { timeout: 5000 });
check(results, 'all can be marked read', (await sidebar.getByRole('link', { name: /unread/ }).count()) === 0);
await allRead;
await B.reload();
await B.getByRole('link', { name: 'Draft the brief' }).waitFor({ timeout: 10000 });
check(results, 'what was read stays read', (await B.getByRole('button', { name: 'Mark all read' }).count()) === 0);

await B.getByRole('link', { name: 'Draft the brief' }).click();
await B.waitForURL((u) => u.pathname === `${a.url}/t/${a.tasks[0]}`, { timeout: 15000 });
check(results, 'an update leads to its task', true);

report(results, [...alice.problems, ...ben.problems]);
await alice.browser.close();
