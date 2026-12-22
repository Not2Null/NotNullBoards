'use client';

import type { ComponentProps, ReactNode } from 'react';
import { Button } from './Button';

type Props = Omit<ComponentProps<typeof Button>, 'icon' | 'aria-label' | 'children'> & {
  /** Says what it does: read out by screen readers and shown on hover. */
  label: string;
  children: ReactNode;
};

/** A button that shows only an icon. It always has a name. */
export function IconButton({ label, variant = 'ghost', title = label, children, ...rest }: Props) {
  return (
    <Button variant={variant} title={title} {...rest} icon aria-label={label}>
      {children}
    </Button>
  );
}
