// Initials, and how near a date is. Dates and words for people: lib/i18n. Dates in the data are YYYY-MM-DD.
const ARABIC = /\p{Script=Arabic}/u;

export function initials(name: string): string {
  const parts = name.replace(/^Sample:\s*/, '').trim().split(/\s+/).filter(Boolean);
  const first = (part: string) => Array.from(part)[0] ?? '';
  const a = first(parts[0] ?? '?');
  // The article says nothing about a family name: الخطيب is خ.
  const b = parts.length > 1 ? first(parts[parts.length - 1]!.replace(/^ال(?=..)/, '')) : '';
  // Arabic letters would join into one shape; the non-joiner keeps them apart.
  return (a + (b && ARABIC.test(a + b) ? '\u200C' : '') + b).toUpperCase();
}

export function dueState(dueOn: string | null, today: string): 'none' | 'overdue' | 'today' | 'soon' | 'later' {
  if (!dueOn) return 'none';
  if (dueOn < today) return 'overdue';
  if (dueOn === today) return 'today';
  return dueOn <= addDaysKey(today, 3) ? 'soon' : 'later';
}

function addDaysKey(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
