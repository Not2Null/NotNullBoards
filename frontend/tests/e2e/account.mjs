// The account page: devices, a copy of one's data, and deleting the account while a team goes on. In English, and the dialog in Arabic.
import { readFile } from 'node:fs/promises';
import { call, check, makeAll, openPage, playwright, report, shot } from './lib.mjs';

const pw = await playwright();
const results = [];
const { browser, page, problems } = await openPage(pw);
const phone = await openPage(pw, { ctx: { browser }, viewport: { width: 390, height: 844 }, touch: true, locale: 'ar-EG' });
const friend = await openPage(pw, { ctx: { browser } });
for (const p of [page, phone.page, friend.page]) p.setDefaultTimeout(15000);
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const PASSWORD = 'correct horse 42';

try {
  const mine = await makeAll(page, ['Water the plants']);
  const team = await makeAll(friend.page, ['Plan the launch']);
  const { invite } = await call(friend.page, 'POST', `/workspaces/${team.ws}/invites`, { role: 'member' });
  await call(page, 'POST', '/invites/join', { token: invite.token });
  await call(page, 'POST', `/tasks/${team.tasks[0]}/comments`, { body: 'I can bring the cake' });

  // Two devices. Ending the other one signs it out while it is open.
  await phone.page.goto('/sign-in');
  await call(phone.page, 'POST', '/auth/login', { email: mine.email, password: PASSWORD });
  await phone.page.goto('/account');
  await phone.page.getByRole('heading', { name: 'الأجهزة' }).waitFor();
  await phone.page.getByText('هذا الجهاز', { exact: true }).waitFor();
  check(results, 'the account page in Arabic fits a phone', (await sideways(phone.page)) <= 0);
  await page.goto('/account');
  const devices = page.getByRole('region', { name: 'Devices' }).getByRole('listitem');
  await devices.nth(1).waitFor();
  check(results, 'both devices are listed, and which one this is', (await devices.count()) === 2 && (await page.getByText('This device', { exact: true }).count()) === 1, (await devices.allInnerTexts()).join(' | '));
  await shot(page, 'account-devices');
  await devices.getByRole('button', { name: /^Sign out / }).click();
  await phone.page.waitForURL(/\/sign-in/);
  await page.waitForFunction(() => document.querySelectorAll('[aria-labelledby="devices-h"] li').length === 1);
  check(results, 'ending the other session signs that device out at once', true);

  // The copy of one's data.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
  const data = JSON.parse(await readFile(await download.path(), 'utf8'));
  check(results, 'the download has the tasks and comments', download.suggestedFilename() === 'tickln-data.json' && data.tasks.some((t) => t.title === 'Water the plants') && data.comments.some((c) => c.body === 'I can bring the cake'));

  // The only owner of a team is told what is in the way.
  await friend.page.goto('/account');
  await friend.page.getByRole('button', { name: 'Delete account' }).click();
  const stuck = friend.page.getByRole('dialog', { name: 'Delete your account?' });
  await stuck.getByRole('link', { name: 'Open settings' }).waitFor();
  check(results, 'the only owner of a team can’t delete the account, and is led to the team', (await stuck.getByLabel('Current password').count()) === 0);

  // The dialog says that a workspace goes on, and then the only other owner leaves it. Nothing is deleted that wasn't on the screen.
  const shared = (await call(page, 'POST', '/workspaces', { name: 'Shared garden' })).workspace.id;
  const joining = (await call(page, 'POST', `/workspaces/${shared}/invites`, { role: 'member' })).invite.token;
  await call(friend.page, 'POST', '/invites/join', { token: joining });
  const friendId = (await call(friend.page, 'GET', '/me')).user.id;
  await call(page, 'PATCH', `/workspaces/${shared}/members/${friendId}`, { role: 'owner' });
  await page.goto('/account');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const promised = page.getByRole('dialog', { name: 'Delete your account?' });
  await promised.getByText(/^Goes on without you: .*Shared garden/).waitFor();
  await call(friend.page, 'DELETE', `/workspaces/${shared}/members/${friendId}`);
  await promised.getByLabel('Current password').fill(PASSWORD);
  await promised.getByRole('button', { name: 'Delete for good' }).click();
  await promised.getByRole('alert').filter({ hasText: 'nothing was deleted' }).waitFor();
  await promised.getByText(/^Deleted with all boards.*Shared garden/).waitFor();
  check(results, 'when a team changed meanwhile nothing is deleted, and the dialog shows what would happen now', (await promised.getByLabel('Current password').inputValue()) === '' && (await call(page, 'GET', `/workspaces/${shared}`)).workspace.name === 'Shared garden');
  await shot(page, 'account-delete-changed');
  await promised.getByRole('button', { name: 'Keep' }).click();

  // Deleting, from the phone in Arabic for the look of it, then for real in English.
  await call(phone.page, 'POST', '/auth/login', { email: mine.email, password: PASSWORD });
  await phone.page.goto('/account');
  await phone.page.getByRole('button', { name: 'حذف الحساب' }).click();
  await phone.page.getByRole('dialog', { name: 'حذف حسابك؟' }).getByLabel('كلمة المرور الحالية').waitFor();
  await shot(phone.page, 'account-delete-arabic');
  await friend.page.goto(`${team.url}/t/${team.tasks[0]}`);
  await friend.page.getByText('I can bring the cake').waitFor();
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await dialog.getByLabel('Current password').fill('not my password');
  await dialog.getByRole('button', { name: 'Delete for good' }).click();
  await dialog.getByText('This isn\'t your current password.').waitFor();
  await shot(page, 'account-delete');
  const said = await dialog.innerText();
  check(results, 'the dialog says what is deleted and what goes on', said.includes(`Workspace 1`) && said.includes('Workspace 2'), said.replaceAll('\n', ' ').slice(0, 200));
  await dialog.getByLabel('Current password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Delete for good' }).click();
  await page.waitForURL(/\/sign-in\?reason=deleted$/);
  await page.getByText('Your account is deleted.').waitFor();
  await phone.page.waitForURL(/\/sign-in/);
  check(results, 'the account is gone, here and on the phone', (await page.evaluate(() => fetch('/api/me').then((r) => r.status))) === 401);
  await friend.page.reload();
  await friend.page.getByText('I can bring the cake').waitFor();
  await friend.page.getByText('Deleted account').first().waitFor();
  check(results, 'the comment stays in the team without the name', (await friend.page.getByText('Person 1').count()) === 0);
  await shot(friend.page, 'account-deleted-comment');
} catch (e) {
  check(results, 'account run', false, e.message.split('\n')[0]);
  await shot(page, 'account-failure-1').catch(() => {});
  await shot(phone.page, 'account-failure-2').catch(() => {});
  await shot(friend.page, 'account-failure-3').catch(() => {});
} finally {
  await browser.close();
}
// Expected here: the wrong password, and the team that changed.
report(results, [...problems, ...phone.problems, ...friend.problems].filter((p) => !/^(422|409) POST .*\/api\/me\/delete$/.test(p)));
