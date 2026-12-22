'use client';

import type { ReactNode } from 'react';
import type { LabelColour } from '@/lib/types';
import { IconClose } from './icons';
import styles from './Chip.module.css';

type Props = {
  children: ReactNode;
  /** A label's colour. It is a second cue: the name is always there. */
  colour?: LabelColour;
  /** With onClick: a chip that is on or off. */
  pressed?: boolean;
  onClick?: () => void;
  /** A chip that can be taken away, such as an active filter. removeLabel says what goes. */
  onRemove?: () => void;
  removeLabel?: string;
  disabled?: boolean;
};

export function Chip({ children, colour, pressed, onClick, onRemove, removeLabel, disabled }: Props) {
  const tint = colour ? { '--chip-bg': `var(--label-${colour}-bg)`, '--chip-fg': `var(--label-${colour}-fg)` } : undefined;
  const style = tint as React.CSSProperties | undefined;
  const content = (
    <>
      {pressed ? <span aria-hidden="true">✓</span> : colour && pressed === false ? <span className={styles.dot} aria-hidden="true" /> : null}
      <bdi className={styles.text}>{children}</bdi>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`${styles.chip} ${styles.button}`} style={style} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
        {content}
      </button>
    );
  }
  return (
    <span className={`${styles.chip} ${onRemove ? styles.removable : ''}`} style={style}>
      {content}
      {onRemove ? (
        <button type="button" className={styles.remove} aria-label={removeLabel} disabled={disabled} onClick={onRemove}>
          <IconClose size={12} />
        </button>
      ) : null}
    </span>
  );
}
