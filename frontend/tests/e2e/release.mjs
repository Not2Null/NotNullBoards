// The release test of docs/EXPERIENCE.md: a new team creates a board, adds a real task, invites a colleague and sees
// that colleague move it. At phone size and with the keyboard alone, in English and then in Arabic in the dark.
import { BASE, check, openPage, playwright, report, shot, watchClipboard, ENGINE } from './lib.mjs';

const runs = {
  en: {
    browser: { locale: 'en-US', colorScheme: 'light' },
    name: 'Your name',
    email: 'Email',
    password: 'Password',
    account: 'Create account',
    board: 'Board name',
    create: 'Create board',
    invite: 'Invite a teammate',
    make: 'Create invite link',
    link: 'Invite link',
    createOne: 'Create one',
    join: 'Join workspace',
    move: (title) => new RegExp(`^Move “.?${title}.?” to…$`),
    moveDialog: 'Move to…',
    moveList: 'List',
    confirm: 'Move',
    slip: (title) => new RegExp(`^Task \\d+: ${title}$`),
    to: 'In progress',
    values: { owner: 'Nadia Karim', mate: 'Sam Lee', team: 'Northwind', board: 'Spring launch', title: 'Book the venue' },
  },
  ar: {
    browser: { locale: 'ar', colorScheme: 'dark' },
    name: 'اسمك',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    account: 'إنشاء الحساب',
    board: 'اسم اللوحة',
    create: 'إنشاء اللوحة',
    invite: 'ادعُ زميلًا',
    make: 'إنشاء رابط دعوة',
    link: 'رابط الدعوة',
    createOne: 'أنشئ حسابًا',
    join: 'الانضمام إلى مساحة العمل',
    move: (title) => new RegExp(`^نقل «.?${title}.?» إلى…$`),
    moveDialog: 'نقل إلى…',
    moveList: 'القائمة',
    confirm: 'نقل',
    slip: (title) => new RegExp(`^المهمة \\d+: ${title}$`),
    to: 'قيد التنفيذ',
    values: { owner: 'نادية كريم', mate: 'سامي الليث', team: 'رياح الشمال', board: 'إطلاق الربيع', title: 'حجز القاعة' },
  },
};

/** Presses Tab until the focus is on the target, as somebody without a mouse would. Fails when it can't be reached. */
async function tabTo(page, target, label) {
  await target.waitFor({ timeout: 10000 });
  // Like Safari, Playwright's WebKit passes over links with Tab. Safari users reach them with Option+Tab or a setting, which
  // the test browser has neither of, so a link is focused directly there. Everything else is still reached with Tab.
  if (ENGINE === 'webkit' && (await target.evaluate((el) => el.tagName === 'A'))) {
    console.log(`NOTE         webkit: Tab passes over links, so ${label} is focused directly`);
    return target.focus();
  }
  for (let i = 0; i < 60; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`The keyboard does not reach ${label}`);
}
const press = async (page, target, label) => {
  await tabTo(page, target, label);
  await page.keyboard.press('Enter');
};
const fill = async (page, target, value, label) => {
  await tabTo(page, target, label);
  await page.keyboard.type(value);
};

async function register(page, w, person, email) {
  await fill(page, page.getByLabel(w.name), person, 'the name');
  await fill(page, page.getByLabel(w.email), email, 'the email address');
  await fill(page, page.getByLabel(w.password, { exact: true }), 'correct horse 42', 'the password');
  await press(page, page.getByRole('button', { name: w.account }), 'the button that makes the account');
}

const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const pw = await playwright();
const results = [];
const problems = [];

for (const [lang, w] of Object.entries(runs)) {
  const v = w.values;
  const phone = { viewport: { width: 390, height: 844 }, touch: true, ...w.browser };
  const owner = await openPage(pw, phone);
  const mate = await openPage(pw, { ...phone, ctx: owner });
  const O = owner.page;
  const M = mate.page;
  const stamp = Date.now().toString(36);
  const widths = [];
  const look = async (page, name) => {
    widths.push([name, await sideways(page)]);
    await shot(page, `release-${lang}-${name}`);
  };

  try {
    const copied = await watchClipboard(owner.context, O);
    await O.goto(`${BASE}/register`);
    await look(O, '1-register');
    await register(O, w, v.owner, `release-${lang}-${stamp}@example.com`);
    await O.waitForURL(/\/start/, { timeout: 15000 });

    // The cursor is already in the team name.
    await O.getByRole('button', { name: w.create }).waitFor();
    await O.keyboard.type(v.team);
    await fill(O, O.getByLabel(w.board), v.board, 'the board name');
    await look(O, '2-start');
    await press(O, O.getByRole('button', { name: w.create }), 'the button that makes the board');
    await O.waitForURL(/\/b\/[^/]+/, { timeout: 15000 });
    check(results, `${lang}: a new team makes its board`, true);

    await O.waitForFunction(() => document.activeElement?.hasAttribute('data-quick-add'), null, { timeout: 10000 });
    await O.keyboard.type(v.title);
    await O.keyboard.press('Enter');
    await O.getByRole('button', { name: w.slip(v.title) }).waitFor({ timeout: 10000 });
    check(results, `${lang}: a real task is added where the cursor was`, true);
    await look(O, '3-first-task');

    await press(O, O.getByRole('button', { name: w.invite }), 'inviting from the next steps');
    await press(O, O.getByRole('button', { name: w.make }), 'making the link');
    const url = await O.getByLabel(w.link).inputValue();
    // The focus is on “copy” as soon as there is something to copy.
    await O.keyboard.press('Enter');
    await look(O, '4-invite');
    check(results, `${lang}: the invitation link is made and copied`, (await copied()) === url);
    await O.keyboard.press('Escape');

    const path = url.slice(new URL(url).origin.length);
    await M.goto(BASE + path);
    await M.getByRole('link', { name: w.createOne }).waitFor({ timeout: 10000 });
    await look(M, '5-invited');
    await press(M, M.getByRole('link', { name: w.createOne }), 'making an account from the invitation');
    await M.waitForURL(/\/register/, { timeout: 15000 });
    await register(M, w, v.mate, `release-${lang}-mate-${stamp}@example.com`);
    await M.waitForURL((u) => u.pathname + u.hash === path, { timeout: 15000 });
    await press(M, M.getByRole('button', { name: w.join }), 'joining');
    await M.waitForURL(/\/b\/[^/]+/, { timeout: 15000 });
    await M.getByRole('button', { name: w.slip(v.title) }).waitFor({ timeout: 10000 });
    check(results, `${lang}: the colleague joins and lands on the board`, true);
    await look(M, '6-colleague-board');

    await press(M, M.getByRole('button', { name: w.move(v.title) }), 'moving the task');
    const dialog = M.getByRole('dialog', { name: w.moveDialog });
    const lists = dialog.getByLabel(w.moveList);
    await tabTo(M, lists, 'the choice of list');
    await M.keyboard.press('ArrowDown');
    await look(M, '7-move');
    await press(M, dialog.getByRole('button', { name: w.confirm, exact: true }), 'the button that moves');
    await dialog.waitFor({ state: 'hidden', timeout: 10000 });

    const column = O.locator('section[aria-labelledby^="list-"]', { has: O.getByRole('heading', { name: w.to, exact: true }) });
    await column.locator('article', { hasText: v.title }).waitFor({ state: 'attached', timeout: 10000 });
    check(results, `${lang}: the owner sees the colleague move it`, true);
    await look(O, '8-owner-sees');

    const over = widths.filter(([, by]) => by > 0);
    check(results, `${lang}: nothing scrolls sideways on the way`, over.length === 0, over.map(([n, by]) => `${n} ${by}px`).join(', '));
  } catch (e) {
    check(results, `${lang}: release run`, false, e.message.split('\n')[0]);
    await shot(O, `release-${lang}-failed-owner`);
    await shot(M, `release-${lang}-failed-mate`);
  }
  problems.push(...owner.problems, ...mate.problems);
  await owner.browser.close();
}

report(results, problems);
