'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './Button.module.css';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'small';
  icon?: boolean;
  busy?: boolean;
  children?: ReactNode;
  /** So that a caller can move the focus to the button. */
  ref?: React.Ref<HTMLButtonElement>;
};

export function Button({ variant = 'secondary', size = 'md', icon = false, busy = false, className, children, disabled, type = 'button', ...rest }: Props) {
  const cls = [
    styles.button,
    styles[variant],
    size === 'small' ? styles.small : '',
    icon ? styles.iconOnly : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <span className={styles.spin} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
