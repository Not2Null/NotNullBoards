import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNext } from '../../lib/safe-next.ts';

test('after signing in, only addresses on this site are followed', () => {
  assert.equal(safeNext('/w/1/b/2?q=a%20b#x'), '/w/1/b/2?q=a%20b#x');
  assert.equal(safeNext('/invite/abc_-1'), '/invite/abc_-1');
  for (const raw of [null, '', 'start', '//evil.example', '/\\evil.example/login', '\\\\evil.example', '/\t/evil.example', '/.//evil.example', '/x/..//evil.example',
    'https://evil.example', 'javascript:alert(1)', '//[', 'http://tickln.invalid/w']) {
    assert.equal(safeNext(raw), '/start', String(raw));
  }
});
