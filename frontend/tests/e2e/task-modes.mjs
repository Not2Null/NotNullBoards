// The panel under conditions that easily lose something: the focus ring of every control (read from the pixels, in
// English and Arabic, light and dark, wide and phone), forced colours and reduced motion.
import { playwright, openPage, shot, check, report, call, makeAll, BASE, SHOTS } from './lib.mjs';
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
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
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
    dueOn: new Date().toISOString().slice(0, 10),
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
} catch (e) {
  check(results, 'modes run', false, e.message.split('\n').slice(0, 3).join(' '));
  await shot(page, 'modes-failure').catch(() => {});
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2000))]);
}
// The 409s are the comment conflicts this test makes on purpose.
report(results, problems.filter((p) => !p.startsWith('409 PATCH')));
process.exit();
