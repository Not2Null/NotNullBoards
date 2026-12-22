import Link from 'next/link';
import { EmptyState } from '@/components/ui/States';

export default function NotFound() {
  return (
    <main id="main" style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 'var(--s-6)' }}>
      <EmptyState title="Page not found" center>
        This link is out of date, or the page was moved. <Link href="/" style={{ textDecoration: 'underline' }}>Back to Tickln</Link>.
      </EmptyState>
    </main>
  );
}
