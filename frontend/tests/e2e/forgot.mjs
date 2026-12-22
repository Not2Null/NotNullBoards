// A forgotten password and confirming an address, with the links from the messages in the local mail folder. Then the same screens in Arabic.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { check, openPage, playwright, registerNew, report, shot } from './lib.mjs';

const MAIL = process.env.TICKLN_MAIL; // set by scripts/run.mjs
if (!MAIL) throw new Error('TICKLN_MAIL must name the folder the API writes its messages to.');

/** The links in the messages of one kind to one address, oldest first. */
async function linksTo(address, page) {
  const links = [];
  for (const name of (await readdir(MAIL)).filter((f) => f.endsWith('.txt')).sort()) {
    const text = await readFile(path.join(MAIL, name), 'utf8');
    const link = text.match(/^https?:\/\/\S+$/m)?.[0];
    if (text.startsWith(`To: ${address}\n`) && link?.includes(`/${page}#`)) links.push(link);
  }
  return links;
}
async function link(address, page, count = 1) {
  for (let i = 0; i < 100; i += 1) {
    const links = await linksTo(address, page).catch(() => []);
    if (links.length >= count) return links[count - 1];
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No message ${count} for ${page}`);
}

const pw = await playwright();
const results = [];
const { browser, page, problems } = await openPage(pw);
const other = await openPage(pw, { ctx: { browser } }); // another device
const arabic = await openPage(pw, { ctx: { browser }, locale: 'ar-EG', viewport: { width: 390, height: 844 } });
for (const p of [page, other.page, arabic.page]) p.setDefaultTimeout(15000);
const sideways = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const signIn = async (p, email, password) => {
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Password').fill(password);
  await p.getByRole('button', { name: 'Sign in' }).click();
};

try {
  const email = await registerNew(page, 'Fatima Forgetful');

  // The address: said on the account page until the link was opened and the button pressed.
  await page.goto('/account');
  const note = page.getByText('This address isn’t confirmed yet.', { exact: false });
  await note.waitFor();
  await shot(page, 'account-unconfirmed');
  await page.getByRole('button', { name: 'Send the link again' }).click();
  await page.getByText('Sent. Look in your mailbox.').waitFor();
  const confirm = await link(email, 'confirm-address', 2);
  await other.page.goto(confirm);
  await other.page.getByRole('heading', { name: 'Confirm your address' }).waitFor();
  await page.reload();
  await note.waitFor();
  check(results, 'opening the link alone confirms nothing', true);
  await other.page.getByRole('button', { name: 'Confirm address' }).click();
  await other.page.getByRole('heading', { name: 'Address confirmed' }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await note.waitFor({ state: 'hidden' });
  check(results, 'after the button the account page no longer asks', true);
  await other.page.goto('about:blank');
  await other.page.goto(confirm);
  await other.page.getByRole('button', { name: 'Confirm address' }).click();
  await other.page.getByRole('heading', { name: 'This link no longer works' }).waitFor();
  check(results, 'a used link says so', true);

  // The password: from the sign-in page to the message, back, and in with the new one.
  await other.page.goto('/sign-in');
  await other.page.getByRole('link', { name: 'Forgot your password?' }).click();
  await other.page.getByRole('button', { name: 'Send link' }).click();
  await other.page.getByText('Enter a valid email address.').waitFor();
  await other.page.getByLabel('Email').fill('nobody-here@example.com');
  await other.page.getByRole('button', { name: 'Send link' }).click();
  const said = async (address) => (await other.page.getByRole('status').filter({ hasText: address }).innerText()).replace(address, '…');
  const unknown = await said('nobody-here@example.com');
  await other.page.getByRole('button', { name: 'Use another address' }).click();
  await other.page.getByLabel('Email').fill(email);
  await other.page.getByRole('button', { name: 'Send link' }).click();
  check(results, 'an unknown address reads the same', unknown === (await said(email)), unknown);
  await shot(other.page, 'forgot-sent');

  const reset = await link(email, 'reset-password');
  const sent = [];
  other.page.on('request', (r) => sent.push(r.url()));
  await other.page.goto(reset);
  await other.page.getByLabel('New password').fill('short');
  await other.page.getByRole('button', { name: 'Save password' }).click();
  await other.page.getByText('Use at least 12 characters.').waitFor();
  await other.page.getByLabel('New password').fill('password123456');
  await other.page.getByRole('button', { name: 'Save password' }).click();
  await other.page.getByText('This password is easy to guess.', { exact: false }).waitFor();
  check(results, 'a password that is easy to guess is refused in words', true);
  await shot(other.page, 'reset-password');
  await other.page.getByLabel('New password').fill('a brand new horse 7');
  await other.page.getByRole('button', { name: 'Save password' }).click();
  await other.page.waitForURL(/\/sign-in\?reason=reset$/);
  await other.page.getByText('Your password is changed.', { exact: false }).waitFor();
  const secret = reset.split('#')[1];
  check(results, 'the secret of the link is in no address the browser asked for', sent.length > 0 && !sent.some((url) => url.split('#')[0].includes(secret)));
  await page.waitForURL(/\/sign-in/);
  check(results, 'the open page on the other device is signed out', true);
  await signIn(other.page, email, 'correct horse 42');
  await other.page.getByRole('alert').filter({ hasText: 'Email or password is wrong' }).waitFor();
  await signIn(other.page, email, 'a brand new horse 7');
  await other.page.waitForURL(/\/start|\/w\//);
  check(results, 'only the new password signs in', true);
  await page.goto(reset);
  await page.getByRole('heading', { name: 'This link no longer works' }).waitFor();
  await page.getByRole('button', { name: 'Get a new link' }).click();
  await page.waitForURL(/\/forgot-password$/);
  check(results, 'a used link leads to a new one', true);

  // In Arabic, on a phone.
  const a = arabic.page;
  await a.goto('/sign-in');
  await a.getByRole('link', { name: 'نسيت كلمة المرور؟' }).click();
  await a.waitForURL(/\/forgot-password$/); // the page before has a field with the same name
  await a.getByLabel('البريد الإلكتروني').fill(email);
  await a.getByRole('button', { name: 'إرسال الرابط' }).click();
  await a.getByRole('heading', { name: 'افتح بريدك' }).waitFor();
  const wide = [await sideways(a)];
  await shot(a, 'forgot-arabic');
  await a.goto(await link(email, 'reset-password', 2));
  await a.getByLabel('كلمة المرور الجديدة').waitFor();
  wide.push(await sideways(a));
  await shot(a, 'reset-arabic');
  check(results, 'the screens in Arabic run right to left and fit a phone', (await a.evaluate(() => document.documentElement.dir)) === 'rtl' && wide.every((px) => px <= 0), wide.join());
} catch (e) {
  check(results, 'forgot run', false, e.message.split('\n')[0]);
  await shot(page, 'forgot-failure-1').catch(() => {});
  await shot(other.page, 'forgot-failure-2').catch(() => {});
  await shot(arabic.page, 'forgot-failure-3').catch(() => {});
} finally {
  await browser.close();
}
// Expected here: the used links and the refused password.
report(results, [...problems, ...other.problems, ...arabic.problems].filter((p) => !/^(404 POST .*\/api\/auth\/(confirm|reset\/check)|422 POST .*\/api\/auth\/reset)$/.test(p)));
