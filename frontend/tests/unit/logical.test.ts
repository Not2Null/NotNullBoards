// Arabic runs right to left, so styles say start and end, never left and right. This reads every stylesheet and every
// inline style. What has to be physical is listed below, each with the reason.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** `file declaration`, exactly. */
const ALLOWED = new Set([
  // A shadow and a transform have no logical form: each has a :dir(rtl) twin that points the other way.
  'components/board/TaskSlip.module.css box-shadow: inset 2px 0 0 var(--accent)',
  'components/board/TaskSlip.module.css box-shadow: inset -2px 0 0 var(--accent)',
  'components/shell/Sidebar.module.css box-shadow: inset 2px 0 0 var(--accent)',
  'components/shell/Sidebar.module.css box-shadow: inset -2px 0 0 var(--accent)',
  'components/shell/Sidebar.module.css transform: translateX(-102%)',
  'components/shell/Sidebar.module.css transform: translateX(102%)',
]);

const PHYSICAL = /^(left|right|(margin|padding|scroll-margin|scroll-padding)-(left|right)|border-(left|right)(-.+)?|border-(top|bottom)-(left|right)-radius)$/;

/** Splits "0 var(--a, 4px) 0 8px" into its four values. */
const values = (v: string) => v.replace(/\s*!important/, '').match(/(?:[^\s()]+|\((?:[^()]|\([^()]*\))*\))+/g) ?? [];

export function physical(property: string, value: string): boolean {
  const v = value.trim();
  if (PHYSICAL.test(property)) return true;
  if (/^(text-align|float|clear)$/.test(property)) return /^(left|right)\b/.test(v);
  const parts = values(v);
  // Four values go top, right, bottom, left: the sides must match.
  if (/^(margin|padding|inset|scroll-margin|scroll-padding|border-width|border-color|border-style)$/.test(property)) return parts.length === 4 && parts[1] !== parts[3];
  // Corners go top left, top right, bottom right, bottom left.
  if (property === 'border-radius') {
    const [tl, tr = tl, br = tl, bl = tr] = parts;
    return tl !== tr || br !== bl;
  }
  if (property === 'box-shadow') return /inset\s+-?[1-9]/.test(v);
  if (property === 'transform') return /translate(X|3d)?\(\s*-?[1-9]/.test(v) && !/translate\w*\(\s*-50%/.test(v);
  return false;
}

const hyphenate = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function findPhysical(file: string, source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const found: [string, string][] = [];
  if (file.endsWith('.css')) {
    for (const m of code.matchAll(/(?<=[{;]\s*)([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) found.push([m[1]!, m[2]!.trim()]);
  } else {
    // Inline styles: camelCase names with a quoted or numeric value.
    const names = 'left|right|margin|padding|marginLeft|marginRight|paddingLeft|paddingRight|borderLeft\\w*|borderRight\\w*|textAlign|float|inset|borderRadius|boxShadow';
    for (const m of code.matchAll(new RegExp(`(?<=[{,]\\s*)(${names})\\s*:\\s*('[^']*'|-?\\d+)`, 'g'))) found.push([hyphenate(m[1]!), m[2]!.replace(/'/g, '')]);
  }
  return found.filter(([p, v]) => physical(p, v)).map(([p, v]) => `${file} ${p}: ${v}`);
}

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.(css|tsx)$/.test(e.name) ? [`${dir}/${e.name}`] : [],
  );
}

test('the check knows a physical style when it sees one', () => {
  const css = '.a { margin-left: 2px; padding: 0 1px 0 2px; text-align: right; border-radius: 3px 0 0 3px; box-shadow: inset 2px 0 red; }';
  assert.equal(findPhysical('a.css', css).length, 5);
  assert.equal(findPhysical('a.tsx', "<i style={{ marginRight: 8, margin: '4px 0 4px 24px', textAlign: 'left' }} />").length, 3);
  const fine = '.a { margin: 0 auto; padding: 1px 2px 3px; inset: 0; border-radius: 6px 6px 0 0; text-align: start; margin-inline-start: 2px; }';
  assert.deepEqual(findPhysical('b.css', fine), []);
});

test('styles say start and end, not left and right', () => {
  const found = ['app', 'components'].flatMap(sources).flatMap((f) => findPhysical(f, readFileSync(join(ROOT, f), 'utf8')));
  assert.deepEqual(found.filter((f) => !ALLOWED.has(f)), []);
  assert.deepEqual([...ALLOWED].filter((a) => !found.includes(a)), [], 'take out what is allowed but no longer there');
});
