'use client';

import { useId, useState, type InputHTMLAttributes } from 'react';
import field from '@/components/ui/Field.module.css';
import { useEarlyTyping } from '@/components/ui/useEarlyTyping';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './auth.module.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; hint?: string; error?: string | null };

/** The server has the whole rule. This part is said before anything is sent. */
export const tooShort = (password: string) => [...password].length < 12;

/** The keyboard of a phone must not correct what is typed. */
const AS_TYPED = { autoCapitalize: 'none', autoCorrect: 'off' } as const;

/** A password that can be looked at before it is sent. Pasting into it works, as in any field. */
export function PasswordField({ label, hint, error, ...rest }: Props) {
  const { t } = useT();
  const id = useId();
  const [shown, setShown] = useState(false);
  useEarlyTyping(id);
  return (
    <div className={field.field}>
      <label htmlFor={id} className={field.label}>
        {label}
      </label>
      <div className={styles.secret}>
        <input
          id={id}
          className={field.input}
          type={shown ? 'text' : 'password'}
          // Shown letters keep their order whatever the language of the page.
          dir={shown ? 'ltr' : undefined}
          {...AS_TYPED}
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hint && !error ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined}
          {...rest}
        />
        <button type="button" className={styles.reveal} aria-pressed={shown} aria-controls={id} onClick={() => setShown((s) => !s)}>
          {t(shown ? 'auth.hide' : 'auth.show')}
        </button>
      </div>
      {/* The message about what is wrong says the rule again, so only one of the two shows. */}
      {hint && !error ? (
        <span id={`${id}-hint`} className={field.hint}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={`${id}-err`} className={field.error}>
          {error}
        </span>
      ) : null}
    </div>
  );
}
