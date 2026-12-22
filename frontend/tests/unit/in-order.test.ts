import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInOrder } from '../../lib/in-order.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('changes to one task are sent one at a time, in order, even after a failure', async () => {
  const order = createInOrder();
  const log: string[] = [];
  const slow = order.run('t', async () => { log.push('a'); await wait(10); log.push('a done'); throw new Error('no'); });
  const next = order.run('t', async () => { log.push('b'); return 2; });
  const other = order.run('u', async () => { log.push('other task'); });
  await assert.rejects(slow);
  assert.equal(await next, 2);
  await other;
  assert.deepEqual(log, ['a', 'other task', 'a done', 'b']);
});

test('a second quick edit counts our own first save as seen', async () => {
  const order = createInOrder();
  const sent: number[] = [];
  const save = (seen: number, answer: number) =>
    order.run('t', async () => {
      const version = order.versionFor('t', seen);
      sent.push(version);
      await wait(1);
      order.saved('t', version, answer);
    });
  await Promise.all([save(5, 6), save(5, 7), save(5, 8)]);
  assert.deepEqual(sent, [5, 6, 7]);
});

test('somebody else’s change in between is not counted as seen', async () => {
  const order = createInOrder();
  const sent: number[] = [];
  const save = (seen: number, answer: number) =>
    order.run('t', async () => {
      const version = order.versionFor('t', seen);
      sent.push(version);
      order.saved('t', version, answer);
    });
  await Promise.all([save(5, 7), save(5, 8)]);
  assert.deepEqual(sent, [5, 5]);
});

test('an edit begun during a save still counts it after the save has ended', async () => {
  const order = createInOrder();
  await order.run('t', async () => order.saved('t', 5, 6));
  await wait(1);
  assert.equal(order.versionFor('t', 5), 6);
  assert.equal(order.versionFor('u', 5), 5);
});
