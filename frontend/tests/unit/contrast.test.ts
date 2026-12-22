// Every text/ground and control/ground pair of the design, measured from the tokens in app/globals.css.
// Text needs 4.5:1 (WCAG 1.4.3); control borders, the focus ring and selection edges need 3:1 (1.4.11).
// A new pair in the design belongs in TEXT or CONTROLS below.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PERSON_COLOURS } from '../../lib/person-colours.ts';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const css = read('app/globals.css').replace(/\/\*[\s\S]*?\*\//g, '');

function declarations(selector: string): Record<string, string> {
  const at = css.indexOf(`${selector} {`);
  assert.notEqual(at, -1, `globals.css has ${selector}`);
  const block = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

const light = declarations(':root');
const chosenDark = declarations(':root[data-theme="dark"]');
const systemDark = declarations(':root:not([data-theme="light"])');
const themes = { light, dark: { ...light, ...chosenDark } };

type Rgba = [number, number, number, number];
function colour(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (hex) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(1) as Rgba;
  const rgb = value.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  assert.ok(rgb, `a colour this test can read: ${value}`);
  return rgb.slice(1).map(Number) as Rgba;
}
/** A tint over an opaque ground, as the screen shows it. */
const over = (top: Rgba, under: Rgba): Rgba => [...[0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3])), 1] as Rgba;

function luminance([r, g, b]: Rgba): number {
  const [x, y, z] = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}
function ratio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** A ground is one token, or "tint on token". */
function ground(tokens: Record<string, string>, name: string): Rgba {
  const [top, under] = name.split(' on ');
  const get = (n: string) => {
    assert.ok(tokens[`--${n}`], `token --${n}`);
    return colour(tokens[`--${n}`]!);
  };
  return under ? over(get(top!), get(under)) : get(top!);
}

const GROUNDS = ['paper', 'surface', 'sunken', 'hover'];
const on = (fg: string, grounds: string[]) => grounds.map((bg) => [fg, bg] as const);
const LABELS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'grey'];

const TEXT = [
  ...on('ink', [...GROUNDS, 'accent-tint on surface', 'accent-tint on sunken', 'danger-tint on surface']),
  ...on('ink-2', [...GROUNDS, 'accent-tint on surface', 'accent-tint on sunken', 'danger-tint on surface']),
  ...on('ink-3', GROUNDS),
  ...on('accent', ['paper', 'surface', 'sunken']),
  ...on('danger', [...GROUNDS, 'danger-tint on paper', 'danger-tint on surface']),
  ['on-accent', 'accent'] as const,
  ['on-danger', 'danger'] as const, // error message at the bottom of the screen
  ['paper', 'ink'] as const, // ordinary message at the bottom of the screen
  ...LABELS.map((c) => [`label-${c}-fg`, `label-${c}-bg`] as const),
];

const CONTROLS = [
  ...on('line-strong', GROUNDS),
  ...on('accent', [...GROUNDS, 'accent-tint on surface']), // focus ring, selection edge
  ...on('danger', ['paper', 'surface']), // border of a wrong field and of a destructive button
];

for (const [theme, tokens] of Object.entries(themes)) {
  for (const [what, pairs, least] of [['text', TEXT, 4.5], ['controls', CONTROLS, 3]] as const) {
    test(`${theme}: ${what} reach ${least}:1`, () => {
      const low = pairs
        .map(([fg, bg]) => ({ pair: `${fg} on ${bg}`, ratio: ratio(ground(tokens, fg), ground(tokens, bg)) }))
        .filter((p) => p.ratio < least)
        .map((p) => `${p.pair}: ${p.ratio.toFixed(2)}`);
      assert.deepEqual(low, []);
    });
  }
}

test('the chosen dark theme and the system one are the same', () => {
  assert.deepEqual(chosenDark, systemDark);
});

test('in dark mode a task is lighter than its list', () => {
  assert.ok(luminance(colour(themes.dark['--surface']!)) > luminance(colour(themes.dark['--sunken']!)));
});

test('the browser frame has the colour of the page', () => {
  const layout = read('app/layout.tsx');
  for (const tokens of Object.values(themes)) assert.ok(layout.includes(`color: '${tokens['--paper']}'`), tokens['--paper']);
});

test('initials read on every colour a person can have', () => {
  // The app's choices, those the server accepts and gives (backend/src/validate.js, demo.js), and the landing sample.
  const server = ['#2563eb', '#0f766e', '#b45309', '#be123c', '#7c3aed', '#15803d', '#0369a1', '#a21caf'];
  const white = colour(light['--avatar-ink']!);
  for (const c of [...PERSON_COLOURS, ...server]) assert.ok(ratio(white, colour(c)) >= 4.5, c);
});
