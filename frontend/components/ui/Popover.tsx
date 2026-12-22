'use client';

// A button with a panel above the page, on the popover API: a click elsewhere or Escape closes it, and it is never
// clipped by what surrounds the button. Menu.tsx uses the same hook.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type ToggleEvent } from 'react';
import styles from './Popover.module.css';

/** `start` lines the panel up with the button's start edge (left, or right in Arabic), `end` with its end edge. */
export function useAnchored(align: 'start' | 'end') {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const box = panel.current;
    const button = trigger.current;
    if (!open || !box || !button) return;
    // Screen coordinates are physical, so this is the one place that says left and top.
    const place = () => {
      const at = button.getBoundingClientRect();
      const fromLeft = (align === 'start') !== (getComputedStyle(button).direction === 'rtl');
      const width = box.offsetWidth;
      const height = box.offsetHeight;
      const x = fromLeft ? at.left : at.right - width;
      const below = at.bottom + 4;
      const above = at.top - 4 - height;
      box.style.left = `${Math.max(8, Math.min(x, document.documentElement.clientWidth - width - 8))}px`;
      box.style.top = `${below + height > window.innerHeight - 8 && above > 8 ? above : below}px`;
      box.dataset.placed = 'true';
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      delete box.dataset.placed;
    };
  }, [open, align]);

  /** Closes the panel and puts focus back on the button. */
  const close = useCallback(() => {
    if (panel.current?.matches(':popover-open')) panel.current.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }, []);

  return {
    open,
    close,
    panel,
    triggerProps: { ref: trigger, popoverTarget: id, 'aria-expanded': open, 'aria-controls': open ? id : undefined },
    panelProps: {
      ref: panel,
      id,
      popover: 'auto' as const,
      onToggle: (e: ToggleEvent<HTMLDivElement>) => setOpen(e.newState === 'open'),
    },
  };
}

type Props = {
  /** Names the button and the panel. */
  label: string;
  /** What the button shows. */
  trigger: ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'start' | 'end';
  triggerClassName?: string;
};

export function Popover({ label, trigger, children, align = 'start', triggerClassName }: Props) {
  const { open, close, triggerProps, panelProps } = useAnchored(align);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) body.current?.querySelector<HTMLElement>('input, select, textarea, button, a[href]')?.focus();
  }, [open]);

  return (
    <>
      <button type="button" className={triggerClassName ?? styles.trigger} aria-label={label} aria-haspopup="dialog" {...triggerProps}>
        {trigger}
      </button>
      <div
        {...panelProps}
        className={styles.panel}
        role="dialog"
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented) return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      >
        {open ? <div ref={body}>{typeof children === 'function' ? children(close) : children}</div> : null}
      </div>
    </>
  );
}
