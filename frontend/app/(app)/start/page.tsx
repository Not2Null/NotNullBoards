import { Suspense } from 'react';
import { Start } from '@/components/workspace/Start';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t('meta.start') };
}

export default function StartPage() {
  return (
    <Suspense fallback={null}>
      <Start />
    </Suspense>
  );
}
