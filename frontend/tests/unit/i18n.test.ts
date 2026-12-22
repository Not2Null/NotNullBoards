import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isolate, translate, translateKnown, translator } from '../../lib/i18n/core.ts';
import { directionOf, pickLocale } from '../../lib/i18n/locale.ts';
import { areas, catalogue, type Key } from '../../lib/i18n/messages/index.ts';
import type { Entry } from '../../lib/i18n/types.ts';

const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];
const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
const all = (e: Entry) => [...new Set((typeof e === 'string' ? [e] : Object.values(e)).flatMap(names))].sort();

test('every key is in one area only', () => {
  const seen = Object.values(areas).flatMap((a) => Object.keys(a.en));
  assert.deepEqual(seen.filter((k, i) => seen.indexOf(k) !== i), []);
});

test('Arabic has the same keys as English, and nothing is empty', () => {
  assert.deepEqual(Object.keys(catalogue.ar).sort(), Object.keys(catalogue.en).sort());
  for (const [locale, messages] of Object.entries(catalogue)) {
    for (const [key, entry] of Object.entries(messages as Record<string, Entry>)) {
      for (const s of typeof entry === 'string' ? [entry] : Object.values(entry)) assert.ok(s.trim(), `${locale} ${key} is empty`);
    }
  }
});

test('both languages ask for the same placeholders', () => {
  for (const key of Object.keys(catalogue.en) as Key[]) {
    const en: Entry = catalogue.en[key];
    const ar: Entry = catalogue.ar[key];
    assert.equal(typeof ar, typeof en, `${key}: one is a plural and the other is not`);
    if (typeof en === 'string' || typeof ar === 'string') {
      assert.deepEqual(all(ar), all(en), key);
      continue;
    }
    // A form may leave the number out (“two tasks” is one word in Arabic), but may not ask for anything new.
    const allowed = new Set([...all(en), 'count']);
    for (const s of [...Object.values(en), ...Object.values(ar)]) for (const n of names(s)) assert.ok(allowed.has(n), `${key}: {${n}}`);
    for (const n of all(en).filter((n) => n !== 'count')) for (const s of Object.values(ar)) assert.ok(names(s).includes(n), `${key} lacks {${n}} in a form`);
    assert.deepEqual(Object.keys(ar).sort(), [...FORMS].sort(), `${key} needs all six Arabic forms`);
  }
});

test('counting picks the right form, with Latin digits in Arabic', () => {
  const count = (locale: 'en' | 'ar', n: number) => translate(locale, 'list.taskCount', { count: n });
  assert.deepEqual([1, 2].map((n) => count('en', n)), ['1 task', '2 tasks']);
  assert.deepEqual([0, 1, 2, 3, 11, 100].map((n) => count('ar', n)), ['لا مهام', 'مهمة واحدة', 'مهمتان', '3 مهام', '11 مهمة', '100 مهمة']);
  assert.equal(translator('ar').number(1234567), new Intl.NumberFormat('ar-u-nu-latn').format(1234567));
  assert.doesNotMatch(translator('ar').longDay('2026-03-04'), /[٠-٩]/);
});

test('days are never moved by the time zone', () => {
  assert.equal(translator('en').day('2026-03-04'), '4 Mar');
  assert.equal(translator('en').longDay('2026-01-01'), '1 Jan 2026');
});

test('how long ago', () => {
  const now = Date.parse('2026-03-20T12:00:00Z');
  const { ago } = translator('en');
  assert.equal(ago('2026-03-20T11:59:50Z', now), 'just now');
  assert.match(ago('2026-03-20T11:55:00Z', now), /5 min/);
  assert.match(ago('2026-03-01T11:55:00Z', now), /1 Mar/);
  assert.equal(translator('ar').ago('2026-03-20T12:00:00Z', now), 'الآن');
});

test('a value in the other writing direction is isolated, others are left alone', () => {
  assert.equal(isolate('Alpha', 'en'), 'Alpha');
  assert.equal(isolate('تصميم', 'en'), '\u2068تصميم\u2069');
  assert.equal(isolate('Alpha', 'ar'), '\u2068Alpha\u2069');
  assert.equal(isolate('تصميم', 'ar'), 'تصميم');
  assert.equal(translate('en', 'slip.label', { number: 3, title: 'Alpha' }), 'Task 3: Alpha');
});

test('the language comes from the cookie, then the browser, then English', () => {
  assert.equal(pickLocale('ar', 'en-GB,en'), 'ar');
  assert.equal(pickLocale(undefined, 'ar-EG,ar;q=0.9,en;q=0.8'), 'ar');
  assert.equal(pickLocale(undefined, 'fr-FR,ar;q=0.5,en;q=0.9'), 'en');
  assert.equal(pickLocale(undefined, 'fr-FR,fr'), 'en');
  assert.equal(pickLocale('xx', 'ar'), 'ar');
  assert.equal(pickLocale(undefined, null), 'en');
  assert.equal(directionOf('ar'), 'rtl');
});

test('an unknown reason has no sentence, so the caller can fall back', () => {
  assert.equal(translateKnown('en', 'error.NO_SUCH_THING'), undefined);
  assert.equal(translateKnown('en', 'error.constructor'), undefined);
  assert.equal(translateKnown('en', 'error.LIMIT_BOARDS', { max: 50 }), 'A workspace can have at most 50 boards.');
});
