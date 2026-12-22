'use client';

import { useId } from 'react';
import { useT } from '@/components/i18n/LocaleProvider';
import type { Translator } from '@/lib/i18n/core';
import styles from './starter.module.css';

/** A list a new board can begin with. A name that is still null is said in the reader's language. */
export type Starter = { key: 'todo' | 'progress' | 'done'; name: string | null; on: boolean };

export const freshStarters = (): Starter[] => [
  { key: 'todo', name: null, on: true },
  { key: 'progress', name: null, on: true },
  { key: 'done', name: null, on: true },
];

export const starterName = (s: Starter, t: Translator['t']) => s.name ?? t(`starter.${s.key}`);

/** What the server is sent: the lists that are kept, with the last of the three as the one for finished work. */
export function startersToSend(starters: Starter[], t: Translator['t']) {
  return starters.filter((s) => s.on).map((s) => ({ name: starterName(s, t).trim(), ...(s.key === 'done' ? { finished: true } : {}) }));
}

export function StarterLists({ value, onChange, error }: { value: Starter[]; onChange: (next: Starter[]) => void; error?: string | null }) {
  const { t } = useT();
  const id = useId();
  const change = (key: Starter['key'], patch: Partial<Starter>) => onChange(value.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  return (
    <fieldset className={styles.set} aria-describedby={`${id}-hint${error ? ` ${id}-err` : ''}`}>
      <legend className={styles.legend}>{t('starter.legend')}</legend>
      <p id={`${id}-hint`} className={styles.hint}>
        {t('starter.hint')}
      </p>
      <ol className={styles.lists}>
        {value.map((s, i) => (
          <li key={s.key} className={styles.row} data-off={!s.on || undefined}>
            <label className={styles.tick}>
              <input type="checkbox" checked={s.on} onChange={(e) => change(s.key, { on: e.target.checked })} />
              <span className="visually-hidden">{t('starter.include', { name: starterName(s, t) })}</span>
            </label>
            <input
              className={styles.name}
              aria-label={t('starter.nameOf', { number: i + 1 })}
              value={starterName(s, t)}
              disabled={!s.on}
              dir="auto"
              maxLength={80}
              aria-invalid={error && s.on && !starterName(s, t).trim() ? true : undefined}
              onChange={(e) => change(s.key, { name: e.target.value })}
            />
            {s.key === 'done' ? <span className={styles.finished}>{t('starter.finished')}</span> : null}
          </li>
        ))}
      </ol>
      {error ? (
        <p id={`${id}-err`} className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
