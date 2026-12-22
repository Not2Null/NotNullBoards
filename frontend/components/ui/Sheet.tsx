'use client';

import type { ComponentProps } from 'react';
import { Dialog } from './Dialog';

/** A dialog that rises from the bottom of a phone screen. Same focus handling and Escape as Dialog. */
export function Sheet(props: Omit<ComponentProps<typeof Dialog>, 'sheet' | 'wide'>) {
  return <Dialog {...props} sheet />;
}
