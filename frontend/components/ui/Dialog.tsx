'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconClose } from './icons';
import { Button } from './Button';
import { useT } from '@/components/i18n/LocaleProvider';
import styles from './Dialog.module.css';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Docked to the bottom edge at full width, for phones. Use <Sheet>. */
  sheet?: boolean;
  /** Element to focus first. Defaults to the first focusable control. */
  initialFocus?: React.RefObject<HTMLElement | null>;
};

/**
 * Native modal dialog: the browser traps focus and inerts the page behind it. On close we hand
 * focus back to whatever opened the dialog, so keyboard users land where they were.
 */
export function Dialog({ open, onClose, title, children, footer, wide, sheet, initialFocus }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const { t } = useT();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      d.showModal();
      const target = initialFocus?.current ?? d.querySelector<HTMLElement>('[data-autofocus], input, textarea, select, button:not([data-close])');
      target?.focus();
    }
    if (!open && d.open) {
      d.close();
    }
  }, [open, initialFocus]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const handleClose = () => {
      onClose();
      const back = returnTo.current;
      returnTo.current = null;
      if (back && document.contains(back)) back.focus();
    };
    d.addEventListener('close', handleClose);
    return () => d.removeEventListener('close', handleClose);
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      className={`${styles.dialog} ${wide ? styles.wide : ''} ${sheet ? styles.sheet : ''}`}
      aria-labelledby={titleId}
      onClick={(e) => {
        // a click on the backdrop (outside the box) closes the dialog
        if (e.target === ref.current) ref.current?.close();
      }}
    >
      <div className={styles.header}>
        <h2 id={titleId} className={styles.title}>
          <bdi>{title}</bdi>
        </h2>
        <Button variant="ghost" size="small" icon className={styles.close} aria-label={t('common.close')} data-close onClick={() => ref.current?.close()}>
          <IconClose />
        </Button>
      </div>
      <div className={styles.body}>{children}</div>
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </dialog>
  );
}
