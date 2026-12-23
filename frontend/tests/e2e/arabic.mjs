// The app in Arabic: the first answer of the server is already right to left, a person can register, make a board,
// add and move tasks with the keyboard, change the language without losing typed text, and nothing scrolls sideways.
import { playwright, openPage, shot, check, report, BASE, skip, ENGINE, saved } from './lib.mjs';

const pw = await playwright();
const results = [];
const tag = Date.now().toString(36);
const { browser, context, page, problems } = await openPage(pw, { viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });

const fonts = [];
const elsewhere = [];
const watch = (p) =>
  p.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname.endsWith('.woff2')) fonts.push(url.pathname.split('/').pop());
    if (url.protocol.startsWith('http') && url.host !== new URL(BASE).host) elsewhere.push(r.url());
  });
watch(page);

// Names and titles in the other writing direction are wrapped in isolation marks.
const slip = (title) => page.getByRole('button', { name: new RegExp(`^المهمة \\d+: \u2068?${title}\u2069?$`) });
const column = (name) => page.locator('section[aria-labelledby^="list-"]', { has: page.getByRole('heading', { name, exact: true }) });
const listNames = () => page.locator('[data-testid="columns"] section > header h2').allTextContents();
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const root = () => page.evaluate(() => `${document.documentElement.lang} ${document.documentElement.dir}`);

async function fits(name) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const over = await sideways();
    check(results, `${name} has no sideways scroll at ${width}`, over <= 0, `${over}px`);
    await shot(page, `arabic-${name}-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function addList(name) {
  await page.getByRole('button', { name: 'إضافة قائمة' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'قائمة جديدة' });
  await dialog.getByLabel('اسم القائمة').fill(name);
  await dialog.getByRole('button', { name: 'إضافة قائمة' }).click();
  await dialog.waitFor({ state: 'hidden' }); // live updates can bring the list a moment before the dialog closes, and it still takes the typing
  await column(name).waitFor();
}

async function addTask(list, title) {
  const input = page.getByLabel(`إضافة مهمة إلى ${list}`);
  await input.fill(title);
  await input.press('Enter');
  await slip(title).waitFor();
}

/** Picks a task up with the keyboard, presses one arrow and drops it. */
async function move(title, arrow, into) {
  await slip(title).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.press(arrow);
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await column(into).locator('article', { hasText: title }).waitFor({ timeout: 8000 });
}

try {
  // The first answer, before any script runs.
  const first = async (headers) => (await (await context.request.get(`${BASE}/`, { headers })).text()).match(/<html[^>]*>/)?.[0] ?? '';
  const arabic = await first({ 'accept-language': 'ar' });
  check(results, 'the server answers an Arabic browser right to left', /lang="ar"/.test(arabic) && /dir="rtl"/.test(arabic), arabic);
  const chosen = await first({ 'accept-language': 'ar', cookie: 'tickln-lang=en' });
  check(results, 'the chosen language wins over the browser', /lang="en"/.test(chosen) && /dir="ltr"/.test(chosen), chosen);
  check(results, 'the development page of shared pieces does not exist here', (await context.request.get(`${BASE}/dev/ui`)).status() === 404);

  // An English reader is never sent the Arabic faces.
  const english = await openPage(pw, { ctx: { browser }, locale: 'en-US' });
  const before = fonts.length;
  watch(english.page);
  await english.page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await english.page.evaluate(() => document.fonts.ready);
  const englishFonts = fonts.slice(before);
  check(results, 'the English front page loads no Arabic face', englishFonts.length > 0 && !englishFonts.some((f) => f.includes('arabic')), englishFonts.join(', '));
  problems.push(...english.problems);
  await english.context.close();

  await page.goto(BASE + '/');
  await page.getByRole('button', { name: 'جرّب النسخة التجريبية' }).waitFor();
  await fits('landing');

  await page.goto(BASE + '/register');
  await page.getByLabel('اسمك').fill('ليلى منصور');
  await page.getByLabel('البريد الإلكتروني').fill(`qa-ar-${tag}@example.com`);
  await page.getByLabel('كلمة المرور').fill('correct horse 42');
  await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
  await page.waitForURL(/\/start|\/w\//, { timeout: 15000 });
  check(results, 'registers in Arabic', true);

  // One form for the team and its board. The starter lists are left out, since this test makes its own.
  await page.getByLabel('اسم الفريق').fill('فريق الإطلاق');
  await page.getByLabel('اسم اللوحة').fill('خطة الأسبوع');
  for (const box of await page.getByRole('checkbox').all()) await box.uncheck();
  await page.getByRole('button', { name: 'إنشاء اللوحة' }).click();
  await page.waitForURL(/\/b\/[^/]+/);
  await page.getByText('متصل', { exact: true }).waitFor({ timeout: 15000 });
  await addList('للتنفيذ');
  await addList('قيد التنفيذ');
  await addList('مكتملة');
  await addTask('للتنفيذ', 'Alpha');
  await addTask('للتنفيذ', 'كتابة التقرير');
  check(results, 'makes a board with lists and tasks', true);

  const x = async (name) => (await column(name).boundingBox()).x;
  check(results, 'the lists run from right to left', (await x('للتنفيذ')) > (await x('قيد التنفيذ')) && (await x('قيد التنفيذ')) > (await x('مكتملة')));

  await move('Alpha', 'ArrowLeft', 'قيد التنفيذ');
  check(results, 'the left arrow takes a task to the next list', true);
  await page.getByText(/أُفلِتت .*Alpha.* في قيد التنفيذ/).waitFor({ state: 'attached', timeout: 8000 });
  check(results, 'the move is announced in Arabic', true);
  const back = saved(page, '/move');
  await move('Alpha', 'ArrowRight', 'للتنفيذ');
  await back;
  check(results, 'the right arrow takes it back', true);
  await page.reload();
  await page.getByText('متصل', { exact: true }).waitFor({ timeout: 15000 });
  check(results, 'the move is saved', (await column('للتنفيذ').locator('article').count()) === 2);

  await page.getByRole('button', { name: 'خيارات القائمة للتنفيذ' }).click();
  await page.getByRole('menuitem', { name: 'نقل لليسار' }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="columns"] h2')?.textContent === 'قيد التنفيذ');
  check(results, '“move left” moves a list to the left', (await listNames()).join() === ['قيد التنفيذ', 'للتنفيذ', 'مكتملة'].join(), (await listNames()).join());

  await fits('board');

  // On a phone one list shows at a time; a task moved with the keyboard must not be lost from sight.
  await page.setViewportSize({ width: 390, height: 844 });
  await slip('Alpha').scrollIntoViewIfNeeded();
  await move('Alpha', 'ArrowLeft', 'مكتملة');
  await page.waitForTimeout(500);
  const box = await slip('Alpha').boundingBox();
  check(results, 'on a phone the moved task is in view', box && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  await page.setViewportSize({ width: 1440, height: 900 });

  if (ENGINE !== 'chrome') skip(results, 'a task can be dragged by touch to a list off the left edge', 'moving a finger needs the Chrome DevTools protocol');
  else {
    // By touch on a phone: holding a task at the left edge brings the next list, which starts off screen.
    const phone = await openPage(pw, { ctx: { browser }, viewport: { width: 390, height: 780 }, touch: true, locale: 'ar-EG' });
    await phone.context.addCookies(await context.cookies());
    await phone.page.goto(page.url());
    await phone.page.getByText('متصل', { exact: true }).waitFor({ timeout: 15000 });
    const report2 = phone.page.locator('article').filter({ hasText: 'كتابة التقرير' }).first();
    await report2.scrollIntoViewIfNeeded();
    const at = await report2.boundingBox();
    const cdp = await phone.context.newCDPSession(phone.page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const y = at.y + at.height / 2;
    await touch('touchStart', at.x + at.width / 2, y);
    await phone.page.waitForTimeout(450);
    for (let i = 1; i <= 15; i += 1) {
      await touch('touchMove', at.x + at.width / 2 + ((12 - at.x - at.width / 2) * i) / 15, y);
      await phone.page.waitForTimeout(25);
    }
    await phone.page.waitForTimeout(900);
    await touch('touchEnd');
    const home = phone.page.locator('section[aria-labelledby^="list-"]', { has: phone.page.getByRole('heading', { name: 'للتنفيذ', exact: true }) });
    await phone.page.waitForTimeout(1200);
    const stayed = await home.locator('article', { hasText: 'كتابة التقرير' }).count();
    check(results, 'a task can be dragged by touch to a list off the left edge', stayed === 0);
    problems.push(...phone.problems);
    await shot(phone.page, 'arabic-touch');
    await phone.context.close();
  }

  // Change the language from beside the account link: what is typed stays.
  const typed = page.getByLabel('إضافة مهمة إلى مكتملة');
  await typed.fill('not sent yet');
  await page.getByRole('button', { name: 'اللغة' }).click();
  // The page is asked for again in the new language. Reloading before it has arrived cuts it off, which WebKit reports as an error.
  const here = new URL(page.url()).pathname;
  const again = page.waitForResponse((r) => new URL(r.url()).pathname === here && r.url().includes('_rsc='));
  await page.getByRole('menuitemradio', { name: 'English' }).click();
  await (await again).finished();
  await page.getByText('Live', { exact: true }).waitFor();
  check(results, 'changing to English turns the page left to right', (await root()) === 'en ltr', await root());
  check(results, 'typed text stays through the change', (await page.getByLabel(/^Add a task to \u2068?مكتملة/).inputValue()).includes('not sent yet'));
  await page.waitForFunction(() => document.title.length > 0);
  await page.reload();
  await page.getByText('Live', { exact: true }).waitFor({ timeout: 15000 });
  check(results, 'the choice is remembered', (await root()) === 'en ltr');
  await page.getByRole('button', { name: 'Language' }).click();
  await page.getByRole('menuitemradio', { name: 'العربية' }).click();
  await page.getByText('متصل', { exact: true }).waitFor();
  check(results, 'and back to Arabic', (await root()) === 'ar rtl', await root());

  await slip('Alpha').click();
  await page.getByTestId('task-panel').waitFor();
  await page.getByRole('button', { name: 'إغلاق المهمة' }).waitFor();
  await fits('task');
  await page.getByRole('button', { name: 'إغلاق المهمة' }).click();
  // The address changes once the board's page has arrived. Leaving before that cuts it off, which WebKit reports as an error.
  await page.waitForURL((u) => !u.pathname.includes('/t/'));

  const ws = new URL(page.url()).pathname.split('/')[2];
  await page.goto(`${BASE}/w/${ws}/settings`);
  await page.getByRole('heading', { level: 1, name: 'فريق الإطلاق' }).waitFor();
  await page.waitForTimeout(500);
  await fits('settings');
  await page.goto(`${BASE}/account`);
  await page.getByRole('heading', { level: 1, name: 'الحساب' }).waitFor();
  await fits('account');

  check(results, 'nothing is fetched from another host', elsewhere.length === 0, elsewhere.join(' '));
} catch (e) {
  check(results, 'arabic run', false, e.message.split('\n')[0]);
  await shot(page, 'arabic-failure').catch(() => {});
} finally {
  await browser.close();
}
report(results, problems);
