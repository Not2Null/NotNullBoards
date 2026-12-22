'use client';

import { useState } from 'react';
import { useT } from '@/components/i18n/LocaleProvider';
import { todayKey } from '@/lib/filters';
import { addDays, firstDayOfWeek, nextWeek } from '@/lib/task-dates';
import styles from './DueChoice.module.css';

/** A day with its weekday, and the year when it isn't this one: “Thu 24 Dec”. */
export function useDayName() {
  const { locale } = useT();
  return (key: string) =>
    new Intl.DateTimeFormat(locale === 'ar' ? 'ar-u-ca-gregory-nu-latn' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: key.slice(0, 4) === todayKey().slice(0, 4) ? undefined : 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${key}T00:00:00Z`));
}

/** Today, tomorrow, next week, or a date. `onPick` with null takes the date away. */
export function DueChoice({ value, onPick, close }: { value: string | null; onPick: (value: string | null) => void; close: () => void }) {
  const { t, locale } = useT();
  const dayName = useDayName();
  const today = todayKey();
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const quick = [
    { label: t('task.today'), day: today },
    { label: t('task.tomorrow'), day: addDays(today, 1) },
    { label: t('task.nextWeek'), day: nextWeek(today, firstDayOfWeek(locale, navigator.languages)) },
  ];

  function change(next: string) {
    setError(false);
    // Typing a year goes through 0002, 0020 and 0202. The server takes 2000 to 2099.
    if (!/^20\d\d-/.test(next)) return setTyped(next);
    setTyped(null);
    if (next !== value) onPick(next);
  }

  function leave(input: HTMLInputElement) {
    const partial = input.validity.badInput;
    if (typed === null && !partial) return;
    setTyped(null);
    if (typed === '' && !partial) {
      if (value) onPick(null);
      return;
    }
    input.value = value ?? '';
    setError(true);
  }

  return (
    <div className={styles.due}>
      {quick.map((q, i) => (
        <button
          key={q.label}
          type="button"
          className={styles.quick}
          aria-pressed={value === q.day}
          data-first={i === 0 || undefined}
          onClick={() => {
            if (value !== q.day) onPick(q.day);
            close();
          }}
        >
          <span>{q.label}</span>
          <span className={styles.day}>{dayName(q.day)}</span>
        </button>
      ))}
      <label className={styles.date}>
        <span>{t('task.date')}</span>
        <input
          type="date"
          value={typed ?? value ?? ''}
          min="2000-01-01"
          max="2099-12-31"
          onChange={(e) => change(e.target.value)}
          onBlur={(e) => leave(e.target)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              leave(e.currentTarget);
              if (!e.currentTarget.validity.badInput) close();
            }
          }}
          aria-invalid={error || undefined}
        />
      </label>
      {error ? (
        <p className={styles.error} role="alert">
          {t('task.badDate')}
        </p>
      ) : null}
    </div>
  );
}
