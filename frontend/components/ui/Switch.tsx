'use client';

import { useId, type ReactNode } from 'react';
import styles from './Switch.module.css';

type Option<T extends string> = { value: T; label: ReactNode; lang?: string };
type Props<T extends string> = {
  /** Names the group. */
  label: string;
  hideLabel?: boolean;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
};

/** One choice out of a few, side by side. Native radio buttons, so arrow keys work in both writing directions. */
export function Switch<T extends string>({ label, hideLabel = true, options, value, onChange }: Props<T>) {
  const name = useId();
  return (
    <fieldset className={styles.group}>
      <legend className={hideLabel ? 'visually-hidden' : styles.legend}>{label}</legend>
      <div className={styles.options}>
        {options.map((o) => (
          <label key={o.value} className={styles.option} lang={o.lang}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
