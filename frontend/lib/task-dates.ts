// The quick choices for a due date. Days are YYYY-MM-DD in the reader's own time zone (todayKey in lib/filters).

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 1 is Monday, 7 is Sunday. */
const isoDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
};

type WeekInfo = { firstDay: number };
type WithWeek = Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo };

/**
 * The day a week begins for this reader: by the region of their browser's language when it is the language they read,
 * else by the usual one of that language (Saturday for Arabic, as in ar-EG; Monday for English, as in en-GB).
 */
export function firstDayOfWeek(uiLocale: 'en' | 'ar', browserLocales: readonly string[] = []): number {
  const own = browserLocales.find((l) => l.toLowerCase().startsWith(`${uiLocale}-`));
  const tag = own ?? (uiLocale === 'ar' ? 'ar-EG' : 'en-GB');
  try {
    const locale = new Intl.Locale(tag) as WithWeek;
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    if (info) return info.firstDay;
  } catch {
    // A tag the browser can't read: the usual day below.
  }
  if (/-(US|SA|IL|JP|CA|BR|IN)\b/i.test(tag)) return 7;
  return uiLocale === 'ar' ? 6 : 1;
}

/** The first day of the week after this one. */
export function nextWeek(today: string, firstDay: number): string {
  return addDays(today, ((firstDay - isoDay(today) + 7) % 7) || 7);
}
