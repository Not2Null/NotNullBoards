'use client';

import Link from 'next/link';
import { useT } from '@/components/i18n/LocaleProvider';
import { EmptyState } from '@/components/ui/States';

export default function NotFound() {
  const { t, rich } = useT();
  return (
    <main id="main" style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 'var(--s-6)' }}>
      <EmptyState title={t('notFound.title')} center>
        {rich('notFound.body', {
          link: (
            <Link href="/" style={{ textDecoration: 'underline' }}>
              {t('notFound.link')}
            </Link>
          ),
        })}
      </EmptyState>
    </main>
  );
}
