// Mentions and links in comments and descriptions (docs/API.md, "Mentions"). A mention is stored as `@[<user id>]`.
// That stored text is the only source of truth, also for text that is typed but not saved: a field shows `@Name`
// instead, and every change in the field is mapped back onto the stored text. Pure, so the unit tests run it with Node.

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const mentionPattern = () => new RegExp(`@\\[(${ID})\\]`, 'g');

export type NameOf = (userId: string) => string;

/** Where a mention sits in the text a field shows. */
export type Range = { start: number; end: number; id: string };
export type Projection = { text: string; ranges: Range[] };

/** Stored text as a field shows it. */
export function project(wire: string, nameOf: NameOf): Projection {
  const ranges: Range[] = [];
  let text = '';
  let from = 0;
  for (const match of wire.matchAll(mentionPattern())) {
    text += wire.slice(from, match.index);
    const shown = `@${nameOf(match[1]!)}`;
    ranges.push({ start: text.length, end: text.length + shown.length, id: match[1]! });
    text += shown;
    from = match.index + match[0].length;
  }
  return { text: text + wire.slice(from), ranges };
}

/** Back to the stored form. */
export function toWire({ text, ranges }: Projection): string {
  let out = '';
  let from = 0;
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    out += `${text.slice(from, r.start)}@[${r.id}]`;
    from = r.end;
  }
  return out + text.slice(from);
}

/** Stored text as one line of plain words, for a tooltip or an accessible name. */
export const plainText = (wire: string, nameOf: NameOf) => project(wire, nameOf).text;

/**
 * The field now says `next`, with the caret at `caret`: what that means for the mentions. A mention is one thing:
 * deleting into it takes all of it away, and typing into the middle of it leaves ordinary text.
 */
export function applyEdit(before: Projection, next: string, caret = next.length): { projection: Projection; caret: number } {
  const prev = before.text;
  // What is behind the caret is unchanged; that settles where a repeated letter was typed.
  let tail = 0;
  const tailMax = Math.min(prev.length, next.length - caret);
  while (tail < tailMax && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  let head = 0;
  const headMax = Math.min(prev.length - tail, next.length - tail);
  while (head < headMax && prev[head] === next[head]) head += 1;

  let from = head;
  let to = prev.length - tail;
  const inserted = next.slice(head, next.length - tail);
  const deleting = to > from;
  const touched = before.ranges.filter((r) => (deleting ? r.start < to && r.end > from : r.start < from && r.end > from));
  // A deletion takes the whole of every mention it reaches into.
  if (deleting) {
    for (const r of touched) {
      from = Math.min(from, r.start);
      to = Math.max(to, r.end);
    }
  }
  const text = prev.slice(0, from) + inserted + prev.slice(to);
  const moved = inserted.length - (to - from);
  const ranges = before.ranges
    .filter((r) => !touched.includes(r))
    .map((r) => (r.start >= to ? { ...r, start: r.start + moved, end: r.end + moved } : r));
  return { projection: { text, ranges }, caret: from + inserted.length };
}

/** Puts a mention where `@query` was, followed by a space. */
export function insertMention(before: Projection, from: number, to: number, id: string, name: string): { projection: Projection; caret: number } {
  const shown = `@${name}`;
  const gap = /^\s/.test(before.text.slice(to)) ? '' : ' ';
  const moved = shown.length + gap.length - (to - from);
  const ranges = before.ranges
    .filter((r) => r.end <= from || r.start >= to)
    .map((r) => (r.start >= to ? { ...r, start: r.start + moved, end: r.end + moved } : r));
  ranges.push({ start: from, end: from + shown.length, id });
  ranges.sort((a, b) => a.start - b.start);
  return { projection: { text: before.text.slice(0, from) + shown + gap + before.text.slice(to), ranges }, caret: from + shown.length + 1 };
}

/** The `@…` that is being typed at the caret, if any. Names have spaces, so a few words still count. */
export function queryAt({ text, ranges }: Projection, caret: number): { from: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  // An address is not a mention: the @ has to start a word.
  if (at > 0 && !/[\s([{«"'،؛]/.test(before[at - 1]!)) return null;
  const query = before.slice(at + 1);
  if (query.length > 40 || query.includes('\n') || /^\s/.test(query) || query.split(/\s+/).length > 4) return null;
  if (ranges.some((r) => at >= r.start && at < r.end)) return null;
  return { from: at, query };
}

/** A name without the differences people don't type: case, Arabic vowel marks, and the forms of alef, ya and ta marbuta. */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/\u0671/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

/** People whose name, or a word in it, begins with what was typed; then those who only contain it. */
export function matchPeople<T extends { name: string }>(people: T[], query: string): T[] {
  const q = fold(query.trim());
  if (!q) return people;
  const score = (name: string) => {
    const folded = fold(name);
    if (folded.startsWith(q)) return 0;
    // The article says nothing about a family name: خطيب finds الخطيب.
    if (folded.split(/\s+/).some((word) => word.startsWith(q) || word.replace(/^ال/, '').startsWith(q))) return 1;
    return folded.includes(q) ? 2 : -1;
  };
  return people
    .map((person) => [score(person.name), person] as const)
    .filter(([s]) => s >= 0)
    .sort((a, b) => a[0] - b[0])
    .map(([, person]) => person);
}

export type Segment = { type: 'text'; text: string } | { type: 'mention'; id: string } | { type: 'link'; href: string; text: string };

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"'`«»]+/gi;
/** Punctuation that ends a sentence, not an address. A closing bracket stays when the address opened it. */
function trimLink(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url[url.length - 1]!;
    const opener = ({ ')': '(', ']': '[', '}': '{' } as Record<string, string>)[last];
    if (/[.,;:!?…،؛؟*_~]/.test(last) || (opener && url.split(opener).length < url.split(last).length)) url = url.slice(0, -1);
    else return url;
    if (!url) return url;
  }
}

function withLinks(text: string): Segment[] {
  const out: Segment[] = [];
  let from = 0;
  for (const match of text.matchAll(LINK)) {
    const shown = trimLink(match[0]);
    if (/^(https?:\/\/|www\.)$/i.test(shown) || !shown) continue;
    if (match.index > from) out.push({ type: 'text', text: text.slice(from, match.index) });
    // Only http and https ever become a link, whatever was typed.
    out.push({ type: 'link', href: /^www\./i.test(shown) ? `https://${shown}` : shown, text: shown });
    from = match.index + shown.length;
  }
  if (from < text.length) out.push({ type: 'text', text: text.slice(from) });
  return out;
}

/** Stored text cut into plain text, mentions and web links, for showing it. */
export function segments(wire: string): Segment[] {
  const out: Segment[] = [];
  let from = 0;
  for (const match of wire.matchAll(mentionPattern())) {
    out.push(...withLinks(wire.slice(from, match.index)), { type: 'mention', id: match[1]! });
    from = match.index + match[0].length;
  }
  out.push(...withLinks(wire.slice(from)));
  return out;
}
