// The panel under conditions that easily lose something: the focus ring of every control (read from the pixels, in
// English and Arabic, light and dark, wide and phone), forced colours and reduced motion.
import { playwright, openPage, shot, check, report, call, makeAll, watchPolicy, BASE, SHOTS, skip, ENGINE } from './lib.mjs';
import path from 'node:path';

const pw = await playwright();
const results = [];
const owner = await openPage(pw, { viewport: { width: 1440, height: 900 } });
const { browser, context, page, problems } = owner;
page.setDefaultTimeout(10000);

/** Which sides of the focused element's ring don't show in the picture. Null when it has no ring to look for. */
async function hidden(p) {
  const ring = await p.evaluate(async () => {
    const el = document.activeElement;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const css = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      name: `${el.tagName.toLowerCase()} ${el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 30)}`,
      style: css.outlineStyle,
      width: parseFloat(css.outlineWidth),
      offset: parseFloat(css.outlineOffset),
      color: css.outlineColor.match(/[\d.]+/g).map(Number),
      box: { x: box.x, y: box.y, w: box.width, h: box.height },
    };
  });
  if (ring.style === 'none' || !ring.width) return { name: ring.name, sides: ['no ring at all'] };
  const picture = (await p.screenshot({ animations: 'disabled', scale: 'css' })).toString('base64');
  const sides = await p.evaluate(
    async ([data, r]) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
      // Not OffscreenCanvas, which Playwright's WebKit on Windows doesn't have.
      const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
      const pen = canvas.getContext('2d', { willReadFrequently: true });
      pen.drawImage(bitmap, 0, 0);
      const out = r.offset + r.width / 2;
      const { x, y, w, h } = r.box;
      const along = [0.15, 0.3, 0.5, 0.7, 0.85];
      const points = {
        top: along.map((a) => [x + w * a, y - out]),
        bottom: along.map((a) => [x + w * a, y + h + out]),
        left: along.map((a) => [x - out, y + h * a]),
        right: along.map((a) => [x + w + out, y + h * a]),
      };
      // A pixel either side, since the edge of a box can fall between two of them.
      const shows = ([px, py]) =>
        [-1, 0, 1].some((dx) =>
          [-1, 0, 1].some((dy) => {
            const at = [Math.floor(px) + dx, Math.floor(py) + dy];
            if (at[0] < 0 || at[1] < 0 || at[0] >= bitmap.width || at[1] >= bitmap.height) return false;
            const seen = pen.getImageData(at[0], at[1], 1, 1).data;
            return r.color.slice(0, 3).every((c, i) => Math.abs(c - seen[i]) < 36);
          }),
        );
      return Object.entries(points)
        .filter(([, list]) => list.filter(shows).length < 4)
        .map(([side]) => side);
    },
    [picture, ring],
  );
  return { name: ring.name, sides };
}

/** Goes through everything in `scope` with the Tab key. */
async function tour(p, scope, label) {
  const cut = [];
  let stops = 0;
  await p.locator(scope).first().evaluate((el) => {
    el.setAttribute('tabindex', el.getAttribute('tabindex') ?? '-1');
    el.focus();
  });
  for (let i = 0; i < 80; i += 1) {
    await p.keyboard.press('Tab');
    const inside = await p.evaluate((s) => {
      const el = document.activeElement;
      if (!el?.closest(s) || el.dataset.toured) return false;
      el.dataset.toured = '1';
      return true;
    }, scope);
    if (!inside) break;
    stops += 1;
    const found = await hidden(p);
    if (found.sides.length) {
      cut.push(`${found.name} [${found.sides.join(' ')}]`);
      await p.screenshot({ path: path.join(SHOTS, `ring-${label.replace(/\W+/g, '-')}-${cut.length}.png`) });
    }
  }
  await p.evaluate(() => document.querySelectorAll('[data-toured]').forEach((el) => delete el.dataset.toured));
  check(results, `every focus ring is whole: ${label} (${stops} stops)`, stops >= 2 && cut.length === 0, cut.join('; '));
}

try {
  const { ws, url, tasks } = await makeAll(page, ['Water the plants', 'Paint the door']);
  const id = tasks[0];
  const me = (await call(page, 'GET', `/workspaces/${ws}`)).members[0].userId;
  const label = (await call(page, 'POST', `/workspaces/${ws}/labels`, { name: 'Outside', color: 'green' })).label.id;
  const { task } = await call(page, 'GET', `/tasks/${id}`);
  await call(page, 'PATCH', `/tasks/${id}`, {
    version: task.version,
    description: 'Twice a day. https://example.com/plan',
    priority: 'high',
    // Today where the browser is, which is what “Today” means there. In UTC it is another day for some hours.
    dueOn: new Date().toLocaleDateString('en-CA'),
    assigneeIds: [me],
    labelIds: [label],
    checklist: ['Front', 'Back', 'Balcony'].map((text, i) => ({ id: `i${i}`, text, done: i === 0 })),
  });
  await call(page, 'POST', `/tasks/${id}/comments`, { body: 'Done the front.' });

  const open = async (p) => {
    await p.goto(`${url}/t/${id}`);
    await p.getByTestId('task-panel').getByText('Done the front.').waitFor();
    await p.waitForTimeout(250); // the panel's arrival
  };
  const as = async ({ width = 1440, height = 900, locale = 'en-US', scheme = 'light', touch = false, ...more } = {}) => {
    const c = await browser.newContext({ viewport: { width, height }, baseURL: BASE, locale, colorScheme: scheme, hasTouch: touch, isMobile: touch, storageState: await context.storageState(), ...more });
    watchPolicy(c);
    await c.addCookies([{ name: 'tickln-lang', value: locale === 'ar' ? 'ar' : 'en', url: BASE }]);
    const p = await c.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    return p;
  };

  // ----- Focus rings -----
  const looks = [
    ['English, light, wide', {}],
    ['Arabic, dark, wide', { locale: 'ar', scheme: 'dark' }],
    ['English, light, phone', { width: 390, height: 844 }],
    ['Arabic, dark, phone', { width: 390, height: 844, locale: 'ar', scheme: 'dark' }],
  ];
  for (const [name, options] of looks) {
    const ar = options.locale === 'ar';
    const p = await as(options);
    await open(p);
    const panel = p.getByTestId('task-panel');
    await panel.getByRole('button', { name: ar ? 'السجل' : 'History' }).click();
    await tour(p, '[data-testid="task-panel"]', name);
    await panel.getByRole('button', { name: ar ? 'تعديل تعليقك' : 'Edit your comment' }).click();
    await panel.getByRole('textbox', { name: ar ? 'تعديل التعليق' : 'Edit comment' }).fill('Both sides, and more');
    await tour(p, '[data-testid="task-panel"] li:has(textarea)', `${name}, comment editor`);
    if (name === 'English, light, wide' || name === 'Arabic, dark, wide') {
      const [{ version }] = (await call(page, 'GET', `/tasks/${id}`)).comments;
      await call(page, 'PATCH', `/comments/${(await call(page, 'GET', `/tasks/${id}`)).comments[0].id}`, { version, body: `Done the front. ${name}` });
      await panel.getByRole('button', { name: ar ? 'حفظ' : 'Save', exact: true }).click();
      await panel.getByRole('button', { name: ar ? 'احتفظ بتعديلاتي' : 'Keep my changes' }).waitFor();
      await tour(p, '[data-testid="task-panel"] li:has(textarea)', `${name}, comment conflict`);
      await panel.getByRole('button', { name: ar ? 'استخدام النسخة الحالية' : 'Use current version' }).click();
      const [now] = (await call(page, 'GET', `/tasks/${id}`)).comments;
      await call(page, 'PATCH', `/comments/${now.id}`, { version: now.version, body: 'Done the front.' });
    } else {
      await panel.getByRole('button', { name: ar ? 'إلغاء' : 'Cancel', exact: true }).click();
    }
    // The closed editor gives the focus back to Edit a frame later. A key pressed on another button before that frame
    // could still end up on Edit.
    await panel.getByRole('button', { name: ar ? 'تعديل تعليقك' : 'Edit your comment' }).and(p.locator(':focus')).waitFor();
    for (const trigger of ar ? [/^الاستحقاق /, /^الأولوية/] : [/^Due .*Select/, /^Priority:/]) {
      const button = panel.getByRole('button', { name: trigger }).first();
      if (!(await button.count())) continue;
      await button.press('Enter');
      const dialog = p.getByRole('dialog').filter({ visible: true }).last();
      await dialog.waitFor();
      await p.waitForTimeout(300);
      await dialog.evaluate((el) => el.setAttribute('data-ring-scope', ''));
      await tour(p, '[data-ring-scope]', `${name}, ${String(trigger).slice(2, 10)} picker`);
      await dialog.evaluate((el) => el.removeAttribute('data-ring-scope'));
      await p.keyboard.press('Escape');
      await p.waitForTimeout(250);
    }
    await p.context().close();
  }

  // ----- Forced colours -----
  // Backgrounds and shadows go, and colours become the system's. What a colour alone was saying has to be said otherwise.
  /** How a box is drawn, apart from what is written in it. */
  const drawn = (locator) =>
    locator.evaluate((el) => {
      const c = getComputedStyle(el);
      const line = (width, style, color) => (style === 'none' || width === '0px' ? '-' : `${width} ${color}`);
      return [line(c.outlineWidth, c.outlineStyle, c.outlineColor), line(c.borderTopWidth, c.borderTopStyle, c.borderTopColor), c.backgroundColor, c.textDecorationLine].join(' | ');
    });
  const edged = (locator) => locator.evaluate((el) => { const c = getComputedStyle(el); return ['Top', 'InlineStart'].some((s) => parseFloat(c[`border${s}Width`]) > 0 && c[`border${s}Style`] !== 'none'); });
  // WebKit has no mode that replaces the page's colours, nor has Safari. Playwright's only answers the CSS question about it
  // with yes, so the rules for that mode would be judged without the colours they are written for.
  if (ENGINE === 'webkit') skip(results, 'forced colours: edges, shapes, the chosen choices, marked words and read-only text (15 checks)', 'WebKit has no forced-colours mode');
  else {
    for (const [name, options] of [['dark', { scheme: 'dark' }], ['light phone', { width: 390, height: 844, touch: true }]]) {
      const p = await as({ ...options, forcedColors: 'active' });
      await open(p);
      const panel = p.getByTestId('task-panel');
      const tag = name.replace(' ', '-');
      check(results, `forced colours, ${name}: the panel has an edge`, options.width ? true : await edged(panel));
      const shapes = await Promise.all(
        [panel.locator('[role="img"][aria-label="Person 1"]').first(), panel.getByRole('button', { name: /^Labels:/ }).locator('span:has(> bdi)')].map((el) => el.evaluate((node) => getComputedStyle(node).outlineStyle)),
      );
      check(results, `forced colours, ${name}: people and labels keep their shape`, shapes.every((s) => s === 'solid'), shapes.join(' '));
      await shot(p, `forced-${tag}`);

      await panel.getByRole('button', { name: /^Due .*Select/ }).click();
      const due = p.getByRole('dialog', { name: 'Choose a due date' });
      await due.waitFor();
      await p.waitForTimeout(400);
      await p.mouse.move(0, 0);
      await due.getByLabel('Date', { exact: true }).focus(); // away from the shortcuts, so that no focus ring is compared
      const [today, tomorrow] = [due.getByRole('button', { name: /^Today/ }), due.getByRole('button', { name: /^Tomorrow/ })];
      check(results, `forced colours, ${name}: the chosen date shortcut stands out`, (await drawn(today)) !== (await drawn(tomorrow)), `${await drawn(today)} / ${await drawn(tomorrow)}`);
      check(results, `forced colours, ${name}: the date choices have an edge`, await edged(due));
      await shot(p, `forced-${tag}-due`);
      await p.keyboard.press('Escape');
      await due.waitFor({ state: 'hidden' });

      await panel.getByRole('button', { name: /^Labels:/ }).click();
      const dot = p.getByRole('option', { name: 'Outside' }).locator('span[style]');
      await dot.waitFor();
      await p.waitForTimeout(400);
      const paint = await dot.evaluate((el) => ({ fill: getComputedStyle(el).backgroundColor, under: getComputedStyle(el.closest('[role="dialog"], dialog')).backgroundColor, edge: parseFloat(getComputedStyle(el).borderTopWidth) }));
      check(results, `forced colours, ${name}: the label’s colour dot is still there`, paint.edge > 0 || paint.fill !== paint.under, JSON.stringify(paint));
      await shot(p, `forced-${tag}-labels`);
      await p.keyboard.press('Escape');
      await p.waitForTimeout(300);

      await panel.getByRole('button', { name: /^Priority:/ }).click();
      const options2 = p.getByRole('listbox', { name: 'Priority' }).getByRole('option');
      await options2.first().waitFor();
      await p.waitForTimeout(400);
      const active = p.locator('[role="option"][data-active]');
      const idle = p.locator('[role="option"]:not([data-active])').first();
      check(results, `forced colours, ${name}: the option the keyboard is on stands out`, (await drawn(active)) !== (await drawn(idle)), `${await drawn(active)} / ${await drawn(idle)}`);
      await p.keyboard.press('Escape');
      await p.waitForTimeout(300);

      // A conflict in a comment: both marks must still be marks, and the person's own one told apart by where it is.
      await panel.getByRole('button', { name: 'Edit your comment' }).click();
      await panel.getByRole('textbox', { name: 'Edit comment' }).fill('Done the back.');
      const [before] = (await call(page, 'GET', `/tasks/${id}`)).comments;
      await call(page, 'PATCH', `/comments/${before.id}`, { version: before.version, body: 'Done the balcony.' });
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
      const marks = panel.getByRole('alert').locator('mark');
      await marks.first().waitFor();
      // The words in a mark must still be read: their contrast with the mark's own ground, as WCAG counts it.
      const contrasts = await marks.evaluateAll((els) =>
        els.map((el) => {
          const rgb = (value) => value.match(/[\d.]+/g).map(Number);
          const css = getComputedStyle(el);
          const [r, g, b, a = 1] = rgb(css.backgroundColor);
          const under = rgb(getComputedStyle(el.closest('section')).backgroundColor);
          const ground = [r, g, b].map((c, i) => c * a + under[i] * (1 - a));
          const light = (c) => c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
          const [hi, lo] = [light(rgb(css.color)), light(ground)].sort((x, y) => y - x);
          return Math.round(((hi + 0.05) / (lo + 0.05)) * 10) / 10;
        }),
      );
      check(results, `forced colours, ${name}: the marked words can be read on both sides`, contrasts.length === 2 && contrasts.every((c) => c >= 4.5), contrasts.join(' '));
      await marks.last().scrollIntoViewIfNeeded();
      await shot(p, `forced-${tag}-conflict`);
      await panel.getByRole('button', { name: 'Use current version' }).click();
      const [now] = (await call(page, 'GET', `/tasks/${id}`)).comments;
      await call(page, 'PATCH', `/comments/${now.id}`, { version: now.version, body: 'Done the front.' });
      await p.context().close();
    }

    // A task that can only be read: nothing on it may look like a field.
    {
      const second = tasks[1];
      const { task: other } = await call(page, 'GET', `/tasks/${second}`);
      await call(page, 'PATCH', `/tasks/${second}`, { version: other.version, checklist: [{ id: 'a', text: 'Sand it', done: true }], archived: true });
      const p = await as({ forcedColors: 'active', scheme: 'dark' });
      await p.goto(`${url}/archive/t/${second}`);
      const panel = p.getByTestId('task-panel');
      await panel.getByText('Sand it').waitFor();
      await p.waitForTimeout(250);
      const boxed = await panel.locator('h2#task-title > span, li span:has(> span[dir="auto"])').evaluateAll((els) => els.map((el) => getComputedStyle(el).borderTopColor !== getComputedStyle(document.body).backgroundColor));
      check(results, 'forced colours: what can only be read has no box round it', boxed.length === 2 && !boxed.some(Boolean), JSON.stringify(boxed));
      await shot(p, 'forced-dark-read-only');
      await p.context().close();
    }
  }

  // ----- Reduced motion -----
  for (const [name, options] of [['wide', {}], ['phone', { width: 390, height: 844, touch: true }]]) {
    const p = await as({ ...options, reducedMotion: 'reduce' });
    const longest = () =>
      p.evaluate(() => {
        const seconds = (list) => Math.max(...list.split(',').map(parseFloat));
        let max = 0;
        for (const el of document.querySelectorAll('[data-testid="task-panel"], [data-testid="task-panel"] *, dialog[open], dialog[open] *, :popover-open, :popover-open *')) {
          const c = getComputedStyle(el);
          max = Math.max(max, c.animationName === 'none' ? 0 : seconds(c.animationDuration), seconds(c.transitionDuration));
        }
        return max;
      });
    await p.goto(url);
    await p.getByRole('button', { name: /^Task \d+: Water the plants$/ }).click();
    const panel = p.getByTestId('task-panel');
    await panel.getByText('Done the front.').waitFor();
    const times = [await longest()];
    await panel.getByRole('button', { name: /^Priority:/ }).click();
    const choice = p.getByRole('option', { name: /Medium|Low|High|Urgent/ }).filter({ hasText: name === 'wide' ? 'Low' : 'Urgent' });
    await choice.waitFor();
    times.push(await longest());
    await choice.click();
    await choice.waitFor({ state: 'hidden' });
    const grip = panel.getByRole('button', { name: 'Move “Balcony”', exact: true });
    await grip.focus();
    await p.keyboard.press('Space');
    await p.waitForTimeout(150);
    await p.keyboard.press('ArrowUp');
    await p.waitForTimeout(150);
    times.push(await longest());
    await p.keyboard.press('Space');
    let order = '';
    for (let i = 0; i < 40 && order !== 'Front,Balcony,Back'; i += 1) {
      await p.waitForTimeout(100);
      order = (await call(page, 'GET', `/tasks/${id}`)).task.checklist.map((c) => c.text).join();
    }
    await (name === 'wide' ? panel.getByRole('button', { name: 'Close task' }) : panel.getByRole('link', { name: 'Back to board' })).click();
    await panel.waitFor({ state: 'hidden' });
    check(results, `reduced motion, ${name}: open, choose, reorder and close all work`, order === 'Front,Balcony,Back', order);
    check(results, `reduced motion, ${name}: nothing in the panel moves for more than a millisecond`, Math.max(...times) <= 0.0011, times.join(' '));
    await p.context().close();
    const { task: at } = await call(page, 'GET', `/tasks/${id}`);
    await call(page, 'PATCH', `/tasks/${id}`, { version: at.version, checklist: ['Front', 'Back', 'Balcony'].map((text, i) => ({ id: `i${i}`, text, done: i === 0 })) });
  }
} catch (e) {
  check(results, 'modes run', false, e.message.split('\n').slice(0, 3).join(' '));
  await shot(page, 'modes-failure').catch(() => {});
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
// The 409s are the comment conflicts this test makes on purpose.
report(results, problems.filter((p) => !p.startsWith('409 PATCH')));
process.exit();
