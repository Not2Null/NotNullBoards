// An invitation from the board to landing on it: made beside the faces, copied, read by somebody without an account,
// kept through registration, and then the pages for a member, a withdrawn link and another account.
import { BASE, call, check, makeAll, openPage, playwright, report, shot } from './lib.mjs';

const pw = await playwright();
const results = [];
const owner = await openPage(pw);
const guest = await openPage(pw, { ctx: owner });
const O = owner.page;
const G = guest.page;

const a = await makeAll(O, ['Welcome the new person']);
await owner.context.grantPermissions(['clipboard-read', 'clipboard-write']);
await O.goto(a.url);
await O.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });

await O.getByRole('button', { name: 'Invite', exact: true }).click();
const dialog = O.getByRole('dialog', { name: 'Invite people' });
check(results, 'the dialog says what each role may do', (await dialog.getByRole('radio', { name: /^Member.*moves tasks/ }).isChecked()) && (await dialog.getByRole('radio', { name: /^Viewer.*changes nothing/ }).count()) === 1);
check(results, 'the dialog says where the link leads', (await dialog.getByText('Private board').count()) > 0);
await dialog.getByRole('button', { name: 'Create invite link' }).click();
const url = await dialog.getByLabel('Invite link').inputValue();
await dialog.getByRole('button', { name: 'Copy link' }).click();
await dialog.getByRole('button', { name: 'Copied' }).waitFor({ timeout: 5000 });
check(results, 'the link is copied, and says so', (await O.evaluate(() => navigator.clipboard.readText())) === url);
await shot(O, 'invite-dialog');

// Whatever is in the address of a request can end up in the log of a web server or a proxy.
const token = url.split(/[/#]/).pop();
const asked = [];
G.on('request', (r) => asked.push(r.url().split('#')[0], r.headers().referer ?? ''));
const path = url.slice(new URL(url).origin.length);
await G.goto(BASE + path);
await G.getByRole('heading', { name: 'Join Workspace 1' }).waitFor({ timeout: 10000 });
check(results, 'the page says who invites, to which team and board', (await G.getByText('Person 1 invites you').count()) === 1 && (await G.getByText('Private board').count()) === 1);
await shot(G, 'invite-signed-out');

await G.getByRole('link', { name: 'Create one' }).click();
await G.getByLabel('Your name').fill('Sam Lee');
const email = `guest-${Date.now().toString(36)}@example.com`;
await G.getByLabel('Email').fill(email);
await G.getByLabel('Password', { exact: true }).fill('correct horse 42');
await G.getByRole('button', { name: 'Create account' }).click();
await G.waitForURL((u) => u.pathname + u.hash === path, { timeout: 15000 });
await G.getByText(email).waitFor({ timeout: 10000 });
check(results, 'after registering the invitation is still there, with the account that will be used', true);
await shot(G, 'invite-signed-in');

await G.getByRole('button', { name: 'Join workspace' }).click();
await G.waitForURL((u) => u.pathname === a.url, { timeout: 15000 });
await G.getByRole('button', { name: /^Task \d+: Welcome the new person$/ }).waitFor({ timeout: 10000 });
check(results, 'joining lands on that board', true);
const told = asked.filter((u) => u.includes(token));
check(results, 'no address that was asked for holds the link', asked.length > 5 && !told.length, [...new Set(told.map((u) => u.replaceAll(token, '<token>').replace(/_rsc=.*/, '')))].join(' '));

await G.goto(BASE + path);
await G.getByRole('button', { name: 'Join workspace' }).click();
await G.getByRole('heading', { name: 'You’re already a member' }).waitFor({ timeout: 10000 });
await shot(G, 'invite-already');
await G.getByRole('button', { name: 'Open the board' }).click();
await G.waitForURL((u) => u.pathname === a.url, { timeout: 15000 });
check(results, 'somebody already in is told so and can open the board', true);

await G.goto(`${BASE}/invite/${token}`);
await G.getByRole('heading', { name: 'Join Workspace 1' }).waitFor({ timeout: 10000 });
check(results, 'a link from before still opens the invitation', true);
await G.getByRole('button', { name: 'Use another account' }).click();
await G.getByRole('button', { name: 'Sign in to join' }).waitFor({ timeout: 10000 });
check(results, 'the account can be changed from the invitation', true);

const { invite } = await call(O, 'POST', `/workspaces/${a.ws}/invites`, { role: 'viewer' });
await call(O, 'DELETE', `/workspaces/${a.ws}/invites/${invite.id}`);
const before = guest.problems.length;
await G.goto(`${BASE}/invite/${invite.token}`); // the way links were written before
await G.getByRole('heading', { name: 'This invitation no longer works' }).waitFor({ timeout: 10000 });
// The server's “no such invitation” is what this step asks for.
guest.problems.splice(before, guest.problems.length - before, ...guest.problems.slice(before).filter((p) => !/^404 POST .*\/api\/invites\/preview$/.test(p)));
check(results, 'a withdrawn link has a clear page of its own', true);
await shot(G, 'invite-gone');

report(results, [...owner.problems, ...guest.problems]);
await owner.browser.close();
