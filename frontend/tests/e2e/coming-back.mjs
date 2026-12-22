// Coming back: the board looked at last is restored, a link followed while signed out leads where it pointed,
// and somebody in the demo can make a real account from the demo's own line.
import { BASE, call, check, makeAll, openPage, playwright, report, shot } from './lib.mjs';

const pw = await playwright();
const results = [];
const me = await openPage(pw);
const P = me.page;

const a = await makeAll(P, ['First board task']);
const second = (await call(P, 'POST', `/workspaces/${a.ws}/boards`, { name: 'Second board' })).board.id;
const there = `/w/${a.ws}/b/${second}`;

await P.goto(`${BASE}${there}`);
await P.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
await P.goto(`${BASE}/start`);
await P.waitForURL((u) => u.pathname === there, { timeout: 15000 });
check(results, 'starting over opens the board looked at last', true);

await P.goto(`${BASE}/account`);
await P.getByRole('button', { name: 'Sign out' }).last().click();
await P.waitForURL((u) => u.pathname === '/', { timeout: 15000 });
await P.goto(`${BASE}/sign-in`);
await P.getByLabel('Email').fill(a.email);
await P.getByLabel('Password', { exact: true }).fill('correct horse 42');
await P.getByRole('button', { name: 'Sign in' }).click();
await P.waitForURL((u) => u.pathname === there, { timeout: 15000 });
check(results, 'signing in again opens it too', true);

await P.context().clearCookies();
await P.goto(`${BASE}${a.url}/list?q=First`);
await P.waitForURL(/\/sign-in\?next=/, { timeout: 15000 });
await P.getByLabel('Email').fill(a.email);
await P.getByLabel('Password', { exact: true }).fill('correct horse 42');
await P.getByRole('button', { name: 'Sign in' }).click();
await P.waitForURL((u) => u.pathname === `${a.url}/list` && u.searchParams.get('q') === 'First', { timeout: 15000 });
check(results, 'a link followed while signed out leads where it pointed, search and all', true);

const demo = await openPage(pw, { ctx: me });
const D = demo.page;
await D.goto(BASE + '/');
await D.getByRole('button', { name: 'Try the demo' }).click();
await D.waitForURL(/\/b\//, { timeout: 20000 });
const line = D.getByRole('complementary', { name: 'Demo' });
await line.getByText(/Deleted (today|tomorrow) at/).waitFor({ timeout: 10000 });
check(results, 'the demo says when it ends', true);
await line.getByRole('link', { name: 'Create your account' }).click();
await D.getByLabel('Your name').fill('No Longer A Guest');
await D.getByLabel('Email').fill(`after-demo-${Date.now().toString(36)}@example.com`);
await D.getByLabel('Password', { exact: true }).fill('correct horse 42');
await D.getByRole('button', { name: 'Create account' }).click();
await D.waitForURL(/\/start/, { timeout: 15000 });
await D.getByLabel('Team name').waitFor({ timeout: 10000 });
check(results, 'from the demo one can make a real account and start a team', (await line.count()) === 0);
await shot(D, 'coming-back-after-demo');

report(results, [...me.problems, ...demo.problems]);
await me.browser.close();
