import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import './fonts.css';
import './globals.css';
import { Toaster } from '@/components/ui/Toaster';
import { LocaleProvider } from '@/components/i18n/LocaleProvider';
import { getT } from '@/lib/i18n/server';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: { default: 'Tickln', template: '%s · Tickln' }, description: t('meta.description') };
}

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

// The faces each language needs on its first screen. Others load when text calls for them (fonts.css).
const PRELOAD = {
  en: ['source-sans-3-latin', 'source-serif-4-latin'],
  ar: ['noto-sans-arabic-arabic', 'noto-naskh-arabic-arabic', 'source-sans-3-latin'],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const { t, locale, dir } = await getT();
  const nonce = (await headers()).get('x-nonce') ?? undefined; // from proxy.ts
  return (
    // The theme script sets data-theme before hydration, so the html attribute is allowed to differ.
    <html lang={locale} dir={dir} suppressHydrationWarning>
      <head>
        {PRELOAD[locale].map((file) => (
          <link key={file} rel="preload" as="font" type="font/woff2" href={`/fonts/v1/${file}.woff2`} crossOrigin="anonymous" />
        ))}
        {/* The browser hides the number from scripts, so it is empty when React compares. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <LocaleProvider locale={locale}>
          <a className="skip-link" href="#main">
            {t('common.skipToContent')}
          </a>
          {children}
          <Toaster />
        </LocaleProvider>
      </body>
    </html>
  );
}
