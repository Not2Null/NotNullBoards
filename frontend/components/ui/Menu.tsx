'use client';

import { createContext, useContext, useEffect, type KeyboardEvent, type ReactNode } from 'react';
import { useAnchored } from './Popover';
import styles from './Menu.module.css';

const CloseCtx = createContext<() => void>(() => {});
const ITEMS = '[role^="menuitem"]:not(:disabled)';

type MenuProps = {
  label: string;
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
  triggerClassName?: string;
  disabled?: boolean;
};

/** Button that opens a list of actions. Arrow keys move between items; Escape returns focus to the button. */
export function Menu({ label, trigger, children, align = 'end', triggerClassName, disabled }: MenuProps) {
  const { open, close, panel, triggerProps, panelProps } = useAnchored(align);

  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>(ITEMS)?.focus();
  }, [open, panel]);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const items = Array.from(panel.current?.querySelectorAll<HTMLElement>(ITEMS) ?? []);
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === 'Tab') {
      // The next Tab goes on from the button.
      close();
    }
  }

  return (
    <span className={styles.wrap}>
      <button type="button" aria-label={label} aria-haspopup="menu" className={`${styles.trigger} ${triggerClassName ?? ''}`} disabled={disabled} {...triggerProps}>
        {trigger}
      </button>
      <div {...panelProps} role="menu" aria-label={label} className={styles.menu} onKeyDown={onKey}>
        {open ? <CloseCtx.Provider value={close}>{children}</CloseCtx.Provider> : null}
      </div>
    </span>
  );
}

type ItemProps = {
  onSelect: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** Set for one choice out of several: the chosen one is marked. */
  checked?: boolean;
  lang?: string;
};

export function MenuItem({ onSelect, children, danger, disabled, checked, lang }: ItemProps) {
  const close = useContext(CloseCtx);
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      lang={lang}
      className={`${styles.item} ${danger ? styles.danger : ''}`}
      disabled={disabled}
      onClick={() => {
        close();
        onSelect();
      }}
    >
      {checked === undefined ? null : (
        <span className={styles.mark} aria-hidden="true">
          {checked ? '✓' : ''}
        </span>
      )}
      {children}
    </button>
  );
}

export function MenuSeparator() {
  return <div className={styles.sep} role="separator" />;
}
