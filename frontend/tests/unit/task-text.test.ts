// The pure parts of the task panel: mentions and links, date shortcuts, checklists and marked differences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, fold, insertMention, matchPeople, plainText, project, queryAt, segments, toWire } from '../../lib/mentions.ts';
import { firstDayOfWeek, nextWeek } from '../../lib/task-dates.ts';
import { itemsFromText, mergeItems, moveItem } from '../../lib/task-checklist.ts';
import { diffWords } from '../../lib/text-diff.ts';

const A = '0b5c1f0e-6a53-4c0e-9d43-2f1f5f6f7a10';
const B = '1b5c1f0e-6a53-4c0e-9d43-2f1f5f6f7a11';
const names: Record<string, string> = { [A]: 'Ahmed Ali', [B]: 'سارة الخطيب' };
const nameOf = (id: string) => names[id] ?? 'Someone';

/** What a browser does when the field's text goes from one value to the next. */
const typed = (wire: string, next: string, caret?: number) => toWire(applyEdit(project(wire, nameOf), next, caret).projection);

test('a field shows names and keeps ids', () => {
  const wire = `Ask @[${A}] and @[${B}], not a@b.com or @Ahmed`;
  const shown = project(wire, nameOf);
  assert.equal(shown.text, 'Ask @Ahmed Ali and @سارة الخطيب, not a@b.com or @Ahmed');
  assert.equal(toWire(shown), wire);
  assert.equal(plainText(`@[${A.replace('0', 'f')}]`, nameOf), '@Someone');
});

test('typing around mentions keeps them; typing into one or deleting into one does not', () => {
  const wire = `Hi @[${A}]!`;
  assert.equal(typed(wire, 'Oh. Hi @Ahmed Ali!', 4), `Oh. Hi @[${A}]!`);
  assert.equal(typed(wire, 'Hi @Ahmed Ali! Thanks'), `Hi @[${A}]! Thanks`);
  // One backspace at the end of a mention takes all of it.
  const gone = applyEdit(project(wire, nameOf), 'Hi @Ahmed Al!', 12);
  assert.deepEqual([toWire(gone.projection), gone.caret], ['Hi !', 3]);
  assert.equal(typed(wire, 'Hi @AhXmed Ali!', 7), 'Hi @AhXmed Ali!');
  // Replacing everything.
  assert.equal(typed(wire, 'x', 1), 'x');
  // The same letter typed next to itself lands where the caret says.
  assert.equal(typed(`@[${A}]`, '@@Ahmed Ali', 1), `@@[${A}]`);
});

test('the @ that is being typed is found, and a choice replaces it', () => {
  const empty = { text: 'Hello @سا', ranges: [] };
  assert.deepEqual(queryAt(empty, empty.text.length), { from: 6, query: 'سا' });
  assert.equal(queryAt({ text: 'mail a@b', ranges: [] }, 8), null);
  assert.equal(queryAt({ text: '@ x', ranges: [] }, 3), null);
  const done = insertMention(empty, 6, 9, B, names[B]!);
  assert.equal(toWire(done.projection), `Hello @[${B}] `);
  assert.equal(done.caret, done.projection.text.length);
  assert.equal(queryAt(done.projection, done.caret), null);
});

test('names are found without vowel marks, hamza or the article', () => {
  const people = [{ name: 'أحمد الخطيب' }, { name: 'Sara Haddad' }, { name: 'مَريم' }, { name: 'Hana' }];
  const found = (q: string) => matchPeople(people, q).map((p) => p.name);
  assert.deepEqual(found('احمد'), ['أحمد الخطيب']);
  assert.deepEqual(found('خطيب'), ['أحمد الخطيب']);
  assert.deepEqual(found('مريم'), ['مَريم']);
  assert.deepEqual(found('ha'), ['Hana', 'Sara Haddad']);
  assert.equal(fold('ÉLODIE'), 'elodie');
});

test('only web addresses become links, without the punctuation after them', () => {
  const found = (text: string) => segments(text).flatMap((s) => (s.type === 'link' ? [[s.text, s.href]] : []));
  assert.deepEqual(found('See https://example.com/a_(b), then www.example.org.'), [
    ['https://example.com/a_(b)', 'https://example.com/a_(b)'],
    ['www.example.org', 'https://www.example.org'],
  ]);
  assert.deepEqual(found('(https://example.com) انظر http://مثال.com، ثم'), [['https://example.com', 'https://example.com'], ['http://مثال.com', 'http://مثال.com']]);
  assert.deepEqual(found('javascript:alert(1) data:text/html,x <b>x</b> https://'), []);
  assert.deepEqual(segments(`a @[${A}] b`), [{ type: 'text', text: 'a ' }, { type: 'mention', id: A }, { type: 'text', text: ' b' }]);
});

test('next week starts on the reader’s first day of the week', () => {
  assert.equal(firstDayOfWeek('en', []), 1);
  assert.equal(firstDayOfWeek('en', ['en-US']), 7);
  assert.equal(firstDayOfWeek('ar', ['en-US']), 6);
  assert.equal(nextWeek('2026-12-22', 1), '2026-12-28'); // Tuesday to Monday
  assert.equal(nextWeek('2026-12-22', 7), '2026-12-27');
  assert.equal(nextWeek('2026-12-22', 6), '2026-12-26');
  assert.equal(nextWeek('2026-12-28', 1), '2027-01-04'); // on the first day itself: a week on
});

test('pasted lines become items without their list marks', () => {
  assert.deepEqual(itemsFromText('- one\n\n* two\r\n3. three\n[x] four\n- [ ] five\nخمسة'), [
    { text: 'one', done: false }, { text: 'two', done: false }, { text: 'three', done: false },
    { text: 'four', done: true }, { text: 'five', done: false }, { text: 'خمسة', done: false },
  ]);
});

test('my new order stays when somebody else added an item', () => {
  const item = (id: string, done = false) => ({ id, text: id, done });
  const base = [item('a'), item('b'), item('c')];
  const mine = moveItem(base, 'c', 0);
  assert.deepEqual(mine.map((c) => c.id), ['c', 'a', 'b']);
  const theirs = [item('a', true), item('b'), item('c'), item('d')];
  assert.deepEqual(mergeItems(base, mine, theirs), [item('c'), item('a', true), item('b'), item('d')]);
  // Without a new order of mine, theirs stays.
  assert.deepEqual(mergeItems(base, [item('a'), item('b', true), item('c')], theirs.slice().reverse()).map((c) => c.id), ['d', 'c', 'b', 'a']);
});

test('differing words are marked, on each side its own', () => {
  const [a, b] = diffWords('Ship the lamp today', 'Ship the red lamp tomorrow');
  const changed = (pieces: { text: string; changed: boolean }[]) => pieces.filter((p) => p.changed).map((p) => p.text.trim());
  assert.deepEqual(changed(a), ['today']);
  assert.deepEqual(changed(b), ['red', 'tomorrow']);
  assert.equal(a.map((p) => p.text).join(''), 'Ship the lamp today');
  assert.equal(b.map((p) => p.text).join(''), 'Ship the red lamp tomorrow');
});
