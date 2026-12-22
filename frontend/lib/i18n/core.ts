// Translating, counting, dates and lists. Pure, so it runs the same on the server, in the browser and in tests.
// Use it through useT() (components/i18n/LocaleProvider), getT() (lib/i18n/server) or tr() (lib/i18n/active).
import { directionOf, type Locale } from './locale.ts';
import { catalogue, type Key, type English } from './messages/index.ts';
import type { Args, Entry } from './types';

/** Latin digits in Arabic too, and the same calendar everywhere. */
const INTL: Record<Locale, string> = { en: 'en-GB', ar: 'ar-u-ca-gregory-nu-latn' };

const cache = new Map<string, unknown>();
function cached<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}
const numbers = (l: Locale) => cached(`n:${l}`, () => new Intl.NumberFormat(INTL[l]));
const plurals = (l: Locale) => cached(`p:${l}`, () => new Intl.PluralRules(INTL[l]));

// A name or title in the other writing direction is isolated, so it can't pull the punctuation around it with it.
const RTL_LETTERS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const LTR_LETTERS = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
export function isolate(value: string, locale: Locale): string {
  const foreign = directionOf(locale) === 'rtl' ? LTR_LETTERS : RTL_LETTERS;
  return foreign.test(value) ? `\u2068${value}\u2069` : value;
}

function template(locale: Locale, key: Key, count: unknown): string {
  const entry: Entry = catalogue[locale][key];
  if (typeof entry === 'string') return entry;
  return entry[plurals(locale).select(Number(count))] ?? entry.other;
}

/** The sentence cut into its text and the values that go between, for sentences with links or other elements. */
export function parts(locale: Locale, key: Key, params: Record<string, unknown> = {}): unknown[] {
  return template(locale, key, params.count)
    .split(/\{(\w+)\}/)
    .map((piece, i) => {
      if (i % 2 === 0) return piece;
      const value = params[piece];
      if (typeof value === 'number') return numbers(locale).format(value);
      if (typeof value === 'string') return isolate(value, locale);
      return value;
    })
    .filter((piece) => piece !== '');
}

export function translate<K extends Key>(locale: Locale, key: K, ...args: Args<English[K]>): string {
  return parts(locale, key, args[0] as Record<string, unknown> | undefined).join('');
}

const DAY_MS = 86_400_000;
const utc = (key: string) => {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};
function dates(locale: Locale, name: string, options: Intl.DateTimeFormatOptions) {
  return cached(`d:${locale}:${name}`, () => new Intl.DateTimeFormat(INTL[locale], options));
}

/** Everything a screen needs to speak one language. */
export function translator(locale: Locale) {
  const t = <K extends Key>(key: K, ...args: Args<English[K]>): string => translate(locale, key, ...args);
  /** A day from the data (YYYY-MM-DD), never shifted by the reader's time zone: “4 Mar”. */
  const day = (key: string) => dates(locale, 'day', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(utc(key));
  /** The same with the year. */
  const longDay = (key: string) => dates(locale, 'long', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(utc(key));
  return {
    locale,
    dir: directionOf(locale),
    t,
    day,
    longDay,
    /** How long ago a moment was: “just now”, “5 min ago”, and after a week the date. */
    ago(iso: string, now = Date.now()): string {
      const diff = Math.max(0, now - new Date(iso).getTime());
      const min = Math.round(diff / 60_000);
      if (min < 1) return translate(locale, 'common.justNow');
      const relative = cached(`r:${locale}`, () => new Intl.RelativeTimeFormat(INTL[locale], { style: locale === 'ar' ? 'long' : 'short' }));
      if (min < 60) return relative.format(-min, 'minute');
      const hours = Math.round(min / 60);
      if (hours < 24) return relative.format(-hours, 'hour');
      if (diff < 6.5 * DAY_MS) return relative.format(-Math.round(hours / 24), 'day');
      return dates(locale, 'ago', { day: 'numeric', month: 'short' }).format(new Date(iso));
    },
    number: (value: number) => numbers(locale).format(value),
    /** A time of day where the reader is: “14:05”. */
    time: (moment: number | string) => dates(locale, 'time', { hour: '2-digit', minute: '2-digit' }).format(new Date(moment)),
    /** “a, b and c” */
    list: (items: string[]) =>
      cached(`l:${locale}`, () => new Intl.ListFormat(INTL[locale], { type: 'conjunction' })).format(items.map((i) => isolate(i, locale))),
  };
}
export type Translator = ReturnType<typeof translator>;

/** A sentence whose key is only known while running, such as an error reason from the server. Undefined when we have none. */
export function translateKnown(locale: Locale, key: string, values: Record<string, unknown> = {}): string | undefined {
  return Object.hasOwn(catalogue.en, key) ? parts(locale, key as Key, values).join('') : undefined;
}
