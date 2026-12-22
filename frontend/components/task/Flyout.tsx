'use client';

// A button with a small panel of choices: beside the button on a wide screen, a sheet from the bottom on a phone.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { useAnchored } from '@/components/ui/Popover';
import { PHONE, TOUCH, useMedia } from './useMedia';
import styles from './Flyout.module.css';

type Props = {
  /** Names the panel. */
  title: string;
  /** Names the button. */
  label: string;
  trigger: ReactNode;
  triggerClassName?: string;
  /** Open as soon as it is there, for a choice that was asked for from somewhere else. */
  autoOpen?: boolean;
  onClosed?: () => void;
  /** The element with data-first gets the focus. */
  children: (close: () => void) => ReactNode;
};

/** On touch a text field is not focused by itself: the keyboard would cover the choices. */
function first(box: HTMLElement | null, touch: boolean) {
  const wanted = (touch && box?.querySelector<HTMLElement>('[data-first-touch]')) || box?.querySelector<HTMLElement>('[data-first]');
  if (wanted) wanted.focus({ preventScroll: true });
}

export function Flyout(props: Props) {
  const phone = useMedia(PHONE);
  return phone ? <AsSheet {...props} /> : <AsPopover {...props} />;
}

function AsPopover({ title, label, trigger, triggerClassName, autoOpen, onClosed, children }: Props) {
  const { open, close, panel, triggerProps, panelProps } = useAnchored('start');
  const touch = useMedia(TOUCH);
  const was = useRef(false);

  useEffect(() => {
    if (autoOpen && panel.current && !panel.current.matches(':popover-open')) panel.current.showPopover();
  }, [autoOpen, panel]);

  useEffect(() => {
    if (open) first(panel.current, touch);
    else if (was.current) onClosed?.();
    was.current = open;
  }, [open, panel, touch, onClosed]);

  return (
    <>
      <button type="button" className={triggerClassName} aria-label={label} aria-haspopup="dialog" {...triggerProps}>
        {trigger}
      </button>
      <div
        {...panelProps}
        className={styles.panel}
        role="dialog"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented) return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      >
        {open ? children(close) : null}
      </div>
    </>
  );
}

function AsSheet({ title, label, trigger, triggerClassName, autoOpen, onClosed, children }: Props) {
  const [open, setOpen] = useState(!!autoOpen);
  const button = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const closed = useCallback(() => {
    setOpen(false);
    onClosed?.();
  }, [onClosed]);

  useEffect(() => {
    if (open) first(body.current, true);
  }, [open]);

  return (
    <>
      <button ref={button} type="button" className={triggerClassName} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        {trigger}
      </button>
      <Sheet title={title} onClose={closed} open={open}>
        <div ref={body}>{open ? children(close) : null}</div>
      </Sheet>
    </>
  );
}
