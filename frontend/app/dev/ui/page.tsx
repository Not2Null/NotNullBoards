import { notFound } from 'next/navigation';
import { Gallery } from './Gallery';

/** Every shared piece in every state, for review. Only in development: a production build answers 404. */
export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Gallery />;
}
