import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './fonts.css';
import './globals.css';
import { Toaster } from '@/components/ui/Toaster';

export const metadata: Metadata = {
  title: { default: 'Tickln', template: '%s · Tickln' },
  description: 'Tickln is a shared task board for small teams: lists, tasks and people, updated live for everyone on the board.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f0e6' },
    { media: '(prefers-color-scheme: dark)', color: '#161411' },
  ],
};

// Runs before first paint so a saved theme never flashes. Only the layout preference is read here.
const themeScript = `(function(){try{var t=localStorage.getItem('tickln-theme');if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The theme script sets data-theme before hydration, so the html attribute is allowed to differ.
    <html lang="en" suppressHydrationWarning>
      <head>
        {['source-sans-3-latin', 'source-serif-4-latin'].map((file) => (
          <link key={file} rel="preload" as="font" type="font/woff2" href={`/fonts/v1/${file}.woff2`} crossOrigin="anonymous" />
        ))}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
