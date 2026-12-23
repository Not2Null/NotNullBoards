// Rewriting a comment, with two people on the same task: by keyboard with a mention, live on the other screen, a
// failed save, both versions after a change from elsewhere, in Arabic, and no Edit for anybody but the author.
import { playwright, openPage, shot, check, report, call, makeAll, watchPolicy, BASE } from './lib.mjs';

const pw = await playwright();
const results = [];
const owner = await openPage(pw, { viewport: { width: 1440, height: 900 } });
const { browser, page, problems } = owner;
page.setDefaultTimeout(10000);
const panel = page.getByTestId('task-panel');
const field = panel.getByRole('textbox', { name: 'Edit comment' });
const EDIT = 'Edit your comment';
const AR = { edit: 'تعديل تعليقك', field: 'تعديل التعليق', save: 'حفظ', edited: 'معدّل' };

try {
  const { ws, url, tasks } = await makeAll(page, ['Water the plants']);
  const id = tasks[0];
  const invite = (await call(page, 'POST', `/workspaces/${ws}/invites`, { role: 'member' })).invite.token;
  const other = await openPage(pw, { ctx: owner, viewport: { width: 1440, height: 900 } });
  const member = other.page;
  member.setDefaultTimeout(10000);
  await member.goto('/sign-in');
  await call(member, 'POST', '/auth/register', { name: 'أحمد الخطيب', email: `ahmed-${Date.now().toString(36)}@example.com`, password: 'correct horse 42' });
  await call(member, 'POST', '/invites/join', { token: invite });
  const ahmed = (await call(page, 'GET', `/workspaces/${ws}`)).members.find((m) => m.name === 'أحمد الخطيب').userId;
  await call(page, 'POST', `/tasks/${id}/comments`, { body: 'First draft' });
  await call(member, 'POST', `/tasks/${id}/comments`, { body: 'Words of the member' });

  const comments = async () => (await call(page, 'GET', `/tasks/${id}`)).comments;
  const saved = async (question) => {
    for (let i = 0; i < 60; i += 1) {
      const all = await comments();
      if (question(all)) return all;
      await page.waitForTimeout(100);
    }
    return comments();
  };

  await page.goto(`${url}/t/${id}`);
  await page.getByText('Live', { exact: true }).waitFor();
  await member.goto(`${url}/t/${id}`);
  const theirPanel = member.getByTestId('task-panel');
  await theirPanel.getByText('First draft').waitFor();
  const mine = panel.getByRole('listitem').nth(0);
  const theirs = panel.getByRole('listitem').nth(1);
  const edit = panel.getByRole('button', { name: EDIT });

  check(results, 'an owner can edit their own comment only, and can delete the member’s', (await edit.count()) === 1 && (await mine.getByRole('button', { name: EDIT }).count()) === 1 && (await theirs.getByRole('button', { name: /^Delete/ }).count()) === 1);

  // ----- By keyboard, with a mention -----
  await edit.press('Enter');
  check(results, 'the text becomes a field, with the focus and the words', (await field.evaluate((el) => el === document.activeElement)) && (await field.inputValue()) === 'First draft');
  await field.press('End');
  await field.pressSequentially(' for @أح');
  await page.getByRole('listbox', { name: 'People to mention' }).waitFor();
  await page.keyboard.press('Enter');
  await shot(page, 'comment-editing');
  await page.keyboard.press('Control+Enter');
  let all = await saved((c) => c[0].version === 2);
  check(results, 'Ctrl+Enter saves, and the mention is stored with the id', all[0].body === `First draft for @[${ahmed}]`, all[0].body);
  await field.waitFor({ state: 'hidden' });
  await page.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === name, EDIT);
  check(results, 'the focus returns to Edit', true);
  await mine.getByRole('button', { name: 'edited' }).waitFor();
  check(results, 'it says that it was edited', true);

  // ----- The other screen -----
  const copy = theirPanel.getByRole('listitem').nth(0);
  await copy.getByText('@أحمد الخطيب').waitFor();
  const when = copy.getByRole('button', { name: 'edited' });
  await when.waitFor();
  check(results, 'the other person sees the new words and “edited” without reloading', true);
  check(results, 'and has no Edit on somebody else’s comment', (await copy.getByRole('button', { name: EDIT }).count()) === 0);
  check(results, 'the exact time of the edit is its description', /^edited \d{1,2} \w{3} \d{4}/.test((await when.getAttribute('title')) ?? ''), await when.getAttribute('title'));
  await when.press('Enter');
  check(results, 'and can be read with the keyboard or a tap', /edited \d{1,2} \w{3} \d{4}/.test(await copy.innerText()));
  await shot(member, 'comment-edited-other-screen');

  // ----- Escape gives up -----
  await edit.click();
  await field.fill('Something else entirely');
  await field.press('Escape');
  await field.waitFor({ state: 'hidden' });
  all = await comments();
  check(results, 'Escape leaves the comment as it was and the task open', (await panel.isVisible()) && all[0].version === 2);
  await edit.click();
  check(results, 'and what was given up is gone', (await field.inputValue()) === 'First draft for @أحمد الخطيب', await field.inputValue());

  // ----- A save that fails -----
  let broken = true;
  await page.route(/\/api\/comments\//, (r) => (broken && r.request().method() === 'PATCH' ? r.abort() : r.continue()));
  await field.fill('Written with care');
  await mine.getByRole('button', { name: 'Save', exact: true }).click();
  await panel.getByRole('alert').filter({ hasText: 'still here' }).waitFor();
  check(results, 'a failed save says so and keeps the text', (await field.inputValue()) === 'Written with care');
  await panel.getByRole('button', { name: 'Close task' }).click();
  await panel.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: /^Task \d+: Water the plants$/ }).click();
  await field.waitFor();
  check(results, 'also after closing and opening the task', (await field.inputValue()) === 'Written with care');
  broken = false;
  await field.press('Control+Enter');
  all = await saved((c) => c[0].body === 'Written with care');
  check(results, 'and it saves when it can', all[0].body === 'Written with care' && all[0].version === 3);
  await page.unroute(/\/api\/comments\//);

  // ----- Changed elsewhere while being edited -----
  const clash = async (elsewhere, here) => {
    await edit.click();
    await field.fill(here);
    const before = (await comments())[0];
    await call(page, 'PATCH', `/comments/${before.id}`, { version: before.version, body: elsewhere });
    // The other screen has it, so the live event has been here too.
    await theirPanel.getByText(elsewhere).waitFor();
    await page.waitForTimeout(300);
    check(results, 'what is typed stays when the comment changes elsewhere', (await field.inputValue()) === here);
    await field.press('Control+Enter');
    const conflict = panel.getByRole('alert').filter({ hasText: 'This comment changed' });
    await conflict.waitFor();
    return conflict;
  };
  let conflict = await clash('Written in another tab', 'Written right here');
  const said = await conflict.innerText();
  check(results, 'both versions are shown, not written over', said.includes('Current version') && said.includes('Your version') && said.includes('another tab') && (await comments())[0].body === 'Written in another tab', said.replace(/\s+/g, ' '));
  check(results, 'with what differs marked', (await conflict.locator('mark').count()) >= 2);
  await shot(page, 'comment-conflict');
  await conflict.getByRole('button', { name: 'Keep my changes' }).click();
  all = await saved((c) => c[0].body === 'Written right here');
  check(results, '“Keep my changes” saves mine over the version that was shown', all[0].body === 'Written right here' && all[0].version === 5, `${all[0].version} ${all[0].body}`);
  await field.waitFor({ state: 'hidden' });
  conflict = await clash('Theirs stands', 'Mine goes');
  await conflict.getByRole('button', { name: 'Use current version' }).click();
  await field.waitFor({ state: 'hidden' });
  await mine.getByText('Theirs stands').waitFor();
  check(results, '“Use current version” keeps the other one', (await comments())[0].body === 'Theirs stands');

  // ----- In Arabic, on the member's own comment -----
  const arabic = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE, locale: 'ar', colorScheme: 'dark', hasTouch: true, isMobile: true, storageState: await other.context.storageState() });
  watchPolicy(arabic);
  await arabic.addCookies([{ name: 'tickln-lang', value: 'ar', url: BASE }]);
  const ar = await arabic.newPage();
  ar.setDefaultTimeout(10000);
  ar.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await ar.goto(`${url}/t/${id}`);
  const arEdit = ar.getByRole('button', { name: AR.edit });
  await arEdit.tap();
  const arField = ar.getByRole('textbox', { name: AR.field });
  await arField.fill('تم الري هذا الصباح');
  await shot(ar, 'comment-editing-arabic-phone');
  const save = ar.getByRole('button', { name: AR.save, exact: true });
  check(results, 'on a phone the buttons are 44 px', (await save.boundingBox()).height >= 43.5);
  await save.tap();
  await ar.getByTestId('task-panel').getByRole('listitem').nth(1).getByRole('button', { name: AR.edited }).waitFor();
  await panel.getByText('تم الري هذا الصباح').waitFor();
  check(results, 'an Arabic edit is saved, marked and live', (await theirs.getByRole('button', { name: 'edited' }).count()) === 1);

  // ----- Deleted by an owner while its author is rewriting it -----
  await arEdit.tap();
  await arField.fill('نص لا يضيع');
  await theirs.getByRole('button', { name: /^Delete/ }).click();
  await theirs.getByRole('group').getByRole('button', { name: 'Delete', exact: true }).click();
  const composer = ar.getByRole('textbox', { name: 'كتابة تعليق' });
  await ar.getByText('حُذف ذلك التعليق', { exact: false }).waitFor();
  check(results, 'the typed words move to the new-comment field', (await composer.inputValue()) === 'نص لا يضيع', await composer.inputValue());
  await arabic.close();

  // ----- A former author who may only look now -----
  await call(member, 'POST', `/tasks/${id}/comments`, { body: 'Before becoming a viewer' });
  await call(page, 'PATCH', `/workspaces/${ws}/members/${ahmed}`, { role: 'viewer' });
  await member.reload();
  await theirPanel.getByText('Before becoming a viewer').waitFor();
  await theirPanel.getByText('Read only').waitFor();
  check(results, 'a viewer has no Edit, even on their own comment', (await theirPanel.getByRole('button', { name: EDIT }).count()) === 0);
  await other.context.close();
} catch (e) {
  check(results, 'comment run', false, e.message.split('\n').slice(0, 3).join(' '));
  await shot(page, 'comment-failure').catch(() => {});
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
// The 409s are the conflicts this test makes on purpose.
report(results, problems.filter((p) => !p.startsWith('409 PATCH')));
process.exit();
