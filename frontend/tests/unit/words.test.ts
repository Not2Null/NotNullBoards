// No word that people read or hear is written into the code: it belongs in lib/i18n/messages, in both languages.
// This reads every source file with the TypeScript parser. It denies by default: any text between tags, and any
// string given to a JSX attribute that isn't listed as technical below, is a finding.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { catalogue } from '../../lib/i18n/messages/index.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
// The catalogue itself, and the gallery of shared pieces that only exists in development.
const SKIP = [/^lib\/i18n\//, /^app\/dev\//];
/** The product's name is written the same in every language. */
const NAMES = new Set(['Tickln']);
/** Strings that look like words and are never shown: what a file may say, one by one. */
const NOT_SHOWN: Record<string, string[]> = { 'lib/board-core.ts': ['title', 'description'] };

/** Attributes and style-like props whose strings are for the machine. Everything else is taken to be words. */
const TECHNICAL = new Set(
  (
    'accept align as autoComplete charSet className color colour content crossOrigin d dir encType enterKeyHint fill focusable ' +
    'form height href htmlFor id inputMode key lang method name opacity pattern preload preserveAspectRatio ref rel role ' +
    'rx ry scope side size sizes src stroke strokeLinecap strokeLinejoin strokeWidth style tabIndex target tone transform ' +
    'triggerClassName type value variant viewBox width x y xmlns cx cy r points ' +
    'aria-atomic aria-autocomplete aria-busy aria-keyshortcuts aria-controls aria-current aria-describedby aria-expanded aria-haspopup aria-hidden aria-invalid ' +
    'aria-labelledby aria-live aria-modal aria-orientation aria-pressed aria-selected aria-sort aria-checked'
  ).split(' '),
);
/** Calls whose string arguments are keys of the catalogue, not words. */
const TRANSLATES = new Set(['t', 'tr', 'rich', 'translate', 'say', 'said']);
/** Calls that show or speak what they are given. */
const SPEAKS = /^(toast|announce|alert|confirm|set\w*(Error|Note|Message|Failure)s?)$/;
/** Object properties that end up on screen. */
const SHOWN_PROPERTY = /^(label|title|message|hint|placeholder|description|text)$/;

const isKey = (s: string) => Object.hasOwn(catalogue.en, s);
const withoutNames = (s: string) => [...NAMES].reduce((rest, name) => rest.replaceAll(name, ''), s);
const hasWords = (s: string) => /\p{L}/u.test(withoutNames(s)) && !isKey(s);
const calleeName = (node: ts.CallExpression) => (ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText());

/** Every string in an expression that could reach the screen. Comparisons, lookups and catalogue calls don't. */
function strings(node: ts.Node, report: (s: string, at: ts.Node) => void): void {
  if (ts.isStringLiteralLike(node)) return report(node.text, node);
  if (ts.isTemplateExpression(node)) {
    report([node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' '), node);
    for (const span of node.templateSpans) strings(span.expression, report);
    return;
  }
  if (ts.isConditionalExpression(node)) return void [node.whenTrue, node.whenFalse].forEach((n) => strings(n, report));
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken) strings(node.left, report);
    if (op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.AmpersandAmpersandToken) strings(node.right, report);
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) strings(node.left, report);
    return;
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return strings(node.expression, report);
  if (ts.isArrayLiteralExpression(node)) return node.elements.forEach((n) => strings(n, report));
  // JSX inside an expression is visited by the walk itself; other calls, lookups and names carry no literal words.
}

export function findWords(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const report = (s: string, at: ts.Node) => {
    if (hasWords(s) && !NOT_SHOWN[file]?.includes(s)) found.push(`${file}:${tree.getLineAndCharacterOfPosition(at.getStart()).line + 1}  ${s.trim()}`);
  };
  const walk = (node: ts.Node) => {
    if (ts.isJsxText(node)) report(node.text.replace(/&\w+;/g, ' '), node);
    else if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) strings(node.expression, report);
    else if (ts.isJsxAttribute(node)) {
      const name = node.name.getText();
      if (!TECHNICAL.has(name) && !name.startsWith('data-') && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) report(node.initializer.text, node);
        else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) strings(node.initializer.expression, report);
      }
    } else if (ts.isCallExpression(node)) {
      const name = calleeName(node);
      if (!TRANSLATES.has(name) && SPEAKS.test(name)) for (const a of node.arguments) strings(a, report);
    } else if (ts.isPropertyAssignment(node) && SHOWN_PROPERTY.test(node.name.getText())) strings(node.initializer, report);
    ts.forEachChild(node, walk);
  };
  walk(tree);
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : [],
  );
}

test('the check finds words wherever they hide', () => {
  const bad = `
    const a = <p>Hello there</p>;
    const b = <input placeholder="Search" />;
    const c = <Button aria-label={open ? 'Close' : t('common.close')} />;
    const d = <p>{count} {count === 1 ? 'task' : 'tasks'}</p>;
    const e = <ErrorState message={error ?? 'Broken'} />;
    const f = <span title={\`Remove \${name}\`} />;
    toast('Saved.');
    setNameError('Missing');
    const g = { label: 'Undo' };
  `;
  assert.equal(findWords('bad.tsx', bad).length, 10);
  const good = `
    const a = <p className="big" dir="auto">{t('common.close')} · Tickln · #{number}</p>;
    const b = <input type="search" placeholder={t(on ? 'common.save' : 'common.add')} data-kind="x" />;
    const c = view === 'board' ? <i aria-current={current ? 'page' : undefined} /> : null;
    toast(t('common.save'), { tone: 'error' });
    const d = { label: 'common.undo' };
  `;
  assert.deepEqual(findWords('good.tsx', good), []);
});

test('no screen has words of its own', () => {
  const files = ['app', 'components', 'lib'].flatMap(sources).filter((f) => !SKIP.some((s) => s.test(f)));
  assert.ok(files.length > 30);
  const found = files.flatMap((f) => findWords(relative(ROOT, join(ROOT, f)).replaceAll('\\', '/'), readFileSync(join(ROOT, f), 'utf8')));
  assert.deepEqual(found, []);
});
