'use client';

import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import styles from './Field.module.css';
import { useEarlyTyping } from './useEarlyTyping';

type Common = { label: string; hint?: string; error?: string | null; hideLabel?: boolean };

/**
 * Which way the text in a field runs: what people write follows its own letters, addresses always run left to right,
 * and an empty field follows the page.
 */
function direction(type: string | undefined, value: unknown, defaultValue: unknown) {
  if (type === 'email' || type === 'url') return 'ltr';
  if (type === 'password' || type === 'number' || type === 'date') return undefined;
  return value || defaultValue ? 'auto' : undefined;
}

/** Props for a text input. ref is passed through so callers can focus the field. */
type InputProps = InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> };

export function TextField({ label, hint, error, hideLabel, className, ref, ...rest }: Common & InputProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  useEarlyTyping(id);
  return (
    <div className={`${styles.field} ${className ?? ''}`}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        className={styles.input}
        dir={direction(rest.type, rest.value, rest.defaultValue)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? hintId : '', error ? errId : ''].filter(Boolean).join(' ') || undefined}
        {...rest}
      />
      {hint ? (
        <span id={hintId} className={styles.hint}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errId} className={styles.error}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function TextArea({ label, hint, error, hideLabel, className, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  const errId = `${id}-err`;
  return (
    <div className={`${styles.field} ${className ?? ''}`}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
        {label}
      </label>
      <textarea
        id={id}
        className={`${styles.input} ${styles.textarea}`}
        dir={direction(undefined, rest.value, rest.defaultValue)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errId : undefined}
        {...rest}
      />
      {hint ? <span className={styles.hint}>{hint}</span> : null}
      {error ? (
        <span id={errId} className={styles.error}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function SelectField({ label, error, hideLabel, className, children, ...rest }: Common & SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  const id = useId();
  return (
    <div className={`${styles.field} ${className ?? ''}`}>
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : styles.label}>
        {label}
      </label>
      <select id={id} className={styles.input} aria-invalid={error ? true : undefined} {...rest}>
        {children}
      </select>
      {error ? <span className={styles.error}>{error}</span> : null}
    </div>
  );
}
