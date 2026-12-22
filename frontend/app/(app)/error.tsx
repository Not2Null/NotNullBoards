'use client';

import { Crash } from '@/components/shell/Crash';

/** The same inside the app, where the sidebar stays. */
export default function AppError({ error, retry }: { error: Error; retry: () => void }) {
  return <Crash error={error} retry={retry} />;
}
