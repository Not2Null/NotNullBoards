// The first minutes of somebody new, in both languages: an account, one form for the team and its board,
// the cursor in the first task, and two quiet next steps that go away once they are done.
import { BASE, check, openPage, playwright, report, shot } from './lib.mjs';

const words = {
  en: {
    locale: 'en-US',
    name: 'Your name',
    email: 'Email',
    password: 'Password',
    account: 'Create account',
    team: 'Team name',
    board: 'Board name',
    firstList: 'Name of list 1',
    drop: 'Include “In progress”',
    dropped: 'In progress',
    kept: 'Done',
    create: 'Create board',
    task: (title) => new RegExp(`^Task \\d+: ${title}$`),
    steps: 'Next steps',
    added: 'Task added',
    invite: 'Invite a teammate',
    dialog: 'Invite people',
    make: 'Create invite link',
    link: 'Invite link',
  },
  ar: {
    locale: 'ar',
    name: 'اسمك',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    account: 'إنشاء الحساب',
    team: 'اسم الفريق',
    board: 'اسم اللوحة',
    firstList: 'اسم القائمة 1',
    drop: 'تضمين «قيد التنفيذ»',
    dropped: 'قيد التنفيذ',
    kept: 'مكتملة',
    create: 'إنشاء اللوحة',
    task: (title) => new RegExp(`^المهمة \\d+: ${title}$`),
    steps: 'الخطوات التالية',
    added: 'أُضيفت مهمة',
    invite: 'ادعُ زميلًا',
    dialog: 'دعوة أشخاص',
    make: 'إنشاء رابط دعوة',
    link: 'رابط الدعوة',
  },
};
const values = {
  en: { person: 'Nadia Karim', team: 'Northwind', boardName: 'Spring launch', list: 'Ideas', title: 'Book the venue' },
  ar: { person: 'نادية كريم', team: 'رياح الشمال', boardName: 'إطلاق الربيع', list: 'أفكار', title: 'حجز القاعة' },
};

const pw = await playwright();
const results = [];
const all = [];

for (const lang of ['en', 'ar']) {
  const w = words[lang];
  const v = values[lang];
  const { browser, page, problems } = await openPage(pw, { locale: w.locale });
  all.push(problems);

  await page.goto(`${BASE}/register`);
  await page.getByLabel(w.name).fill(v.person);
  await page.getByLabel(w.email).fill(`first-${lang}-${Date.now().toString(36)}@example.com`);
  await page.getByLabel(w.password, { exact: true }).fill('correct horse 42');
  await page.getByRole('button', { name: w.account }).click();
  await page.waitForURL(/\/start/, { timeout: 15000 });

  await page.getByLabel(w.team).fill(v.team);
  await page.getByLabel(w.board).fill(v.boardName);
  await page.getByLabel(w.firstList).fill(v.list);
  await page.getByRole('checkbox', { name: w.drop }).uncheck();
  await shot(page, `first-form-${lang}`);
  await page.getByRole('button', { name: w.create }).click();
  await page.waitForURL(/\/b\/[^/]+/, { timeout: 15000 });
  check(results, `${lang}: one form makes the team and the board`, true);

  const inFirstTask = await page.waitForFunction(() => document.activeElement?.hasAttribute('data-quick-add'), null, { timeout: 10000 }).then(
    () => true,
    () => false,
  );
  check(results, `${lang}: the cursor is in the first task`, inFirstTask);
  await page.waitForFunction(() => !location.search.includes('first'), null, { timeout: 5000 });
  check(results, `${lang}: the chosen lists are there and the unticked one is not`, (await page.getByText(v.list, { exact: true }).count()) > 0 && (await page.getByText(w.kept, { exact: true }).count()) > 0 && (await page.getByText(w.dropped, { exact: true }).count()) === 0);

  const steps = page.getByRole('complementary', { name: w.steps });
  await steps.waitFor({ timeout: 10000 });
  await shot(page, `first-board-${lang}`);

  // Only the keyboard: type and Enter, where the cursor already is.
  await page.keyboard.type(v.title);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: w.task(v.title) }).waitFor({ timeout: 10000 });
  await steps.getByText(w.added).waitFor({ timeout: 5000 });
  check(results, `${lang}: the first task is added and its step ticked`, true);

  await steps.getByRole('button', { name: w.invite }).click();
  const dialog = page.getByRole('dialog', { name: w.dialog });
  await dialog.getByRole('button', { name: w.make }).click();
  const link = await dialog.getByLabel(w.link).inputValue();
  check(results, `${lang}: an invitation is made from the next steps`, /\/invite\/.+/.test(link));
  await shot(page, `first-invite-${lang}`);
  await page.keyboard.press('Escape');
  await steps.waitFor({ state: 'detached', timeout: 5000 });
  await page.reload();
  await page.getByRole('button', { name: w.task(v.title) }).waitFor({ timeout: 10000 });
  check(results, `${lang}: with both done the next steps are gone for good`, (await steps.count()) === 0);
  await browser.close();
}

report(results, all.flat());
