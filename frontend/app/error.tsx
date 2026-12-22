'use client';

import { Crash } from '@/components/shell/Crash';

export default function RootError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <main id="main">
      <Crash error={error} retry={retry} />
    </main>
  );
}
