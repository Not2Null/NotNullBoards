// “My tasks”: what is assigned to me in every team, grouped by the day it is due where I am,
// without finished work, and a clear page when there is nothing.
import { BASE, call, check, makeAll, openPage, playwright, report, shot } from './lib.mjs';

const pw = await playwright();
const results = [];
// A place where “today” is another date than in UTC at the hour the test runs: fourteen hours ahead, or eleven behind.
const me = await openPage(pw, { timezoneId: new Date().getUTCHours() >= 10 ? 'Pacific/Kiritimati' : 'Pacific/Pago_Pago' });
const P = me.page;

const a = await makeAll(P, ['Send the invoice', 'Call the printer', 'Plan the offsite', 'Tidy the archive', 'Already shipped', 'Somebody else']);
const user = (await call(P, 'GET', '/me')).user;
const day = (from) =>
  P.evaluate((n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, from);
const give = async (id, dueOn, extra = {}) => {
  const { task } = await call(P, 'GET', `/tasks/${id}`);
  await call(P, 'PATCH', `/tasks/${id}`, { version: task.version, assigneeIds: [user.id], dueOn, ...extra });
};

await give(a.tasks[0], await day(-1), { priority: 'urgent' });
await give(a.tasks[1], await day(0));
await give(a.tasks[2], await day(3));
await give(a.tasks[3], null);
await give(a.tasks[4], await day(-5));
const done = (await call(P, 'POST', `/boards/${a.board}/lists`, { name: 'Done' })).list.id;
await call(P, 'PATCH', `/lists/${done}`, { finished: true });
await call(P, 'POST', `/tasks/${a.tasks[4]}/move`, { listId: done, afterId: null });
// A second team of my own: its task belongs on the same page.
const other = (await call(P, 'POST', '/workspaces', { name: 'Side project', boardName: 'Ideas', lists: [{ name: 'Next' }] }));
const second = (await call(P, 'POST', `/lists/${other.lists[0].id}/tasks`, { title: 'Sketch the logo' })).task.id;
await give(second, await day(0));

await P.goto(`${BASE}/tasks`);
await P.getByRole('heading', { name: 'My tasks' }).waitFor({ timeout: 10000 });
await P.getByText('Send the invoice').waitFor({ timeout: 10000 });
const group = async (name) => (await P.locator(`section[data-group="${name}"] a`).allInnerTexts()).join(' | ');
check(results, 'the groups come in order', (await P.locator('section[data-group]').evaluateAll((s) => s.map((x) => x.dataset.group))).join() === 'overdue,today,upcoming,none');
check(results, 'yesterday is overdue', /Send the invoice/.test(await group('overdue')));
const today = await group('today');
check(results, 'today is my own day, from both teams', /Call the printer/.test(today) && /Sketch the logo/.test(today), today);
check(results, 'later is upcoming', /Plan the offsite/.test(await group('upcoming')));
check(results, 'without a date comes last', /Tidy the archive/.test(await group('none')));
check(results, 'finished work and other people’s tasks are left out', (await P.getByText('Already shipped').count()) === 0 && (await P.getByText('Somebody else').count()) === 0);
await shot(P, 'my-tasks');

await P.getByRole('link', { name: /Call the printer/ }).click();
await P.waitForURL((u) => u.pathname === `${a.url}/t/${a.tasks[1]}`, { timeout: 15000 });
check(results, 'a row opens the task on its board', true);

const fresh = await openPage(pw, { ctx: me });
await makeAll(fresh.page, ['Not for anyone']);
await fresh.page.goto(`${BASE}/tasks`);
await fresh.page.getByRole('heading', { name: 'Nothing is assigned to you' }).waitFor({ timeout: 10000 });
check(results, 'with nothing assigned the page says so', true);
await shot(fresh.page, 'my-tasks-empty');

report(results, [...me.problems, ...fresh.problems]);
await me.browser.close();
