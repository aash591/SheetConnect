import type { Metadata } from 'next';
import Script from 'next/script';
import '@/styles/globals.css';
import { ServiceWorkerRegister } from '@/components/ui/ServiceWorkerRegister';
import { AppConfigProvider } from '@/components/providers/AppConfigProvider';
import { ColorThemeSync } from '@/components/providers/ColorThemeProvider';
import { getAppDescription, getAppName } from '@/lib/app-config';
import { initializeColorTheme, LIGHT_THEME_CHROME } from '@/lib/color-theme';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  const appName = getAppName();
  const appDescription = getAppDescription(appName);

  return {
    title: appName,
    description: appDescription,
    manifest: '/manifest.webmanifest',
    icons: {
      icon: [
        { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
        { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      ],
      apple: '/apple-touch-icon.png',
    },
    appleWebApp: {
      capable: true,
      statusBarStyle: 'default',
      title: appName,
    },
    openGraph: {
      title: appName,
      description: appDescription,
      type: 'website',
    },
  };
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const appName = getAppName();

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content={LIGHT_THEME_CHROME} suppressHydrationWarning />
      </head>
      <body suppressHydrationWarning>
        <Script id="initialize-color-theme" strategy="beforeInteractive">
          {initializeColorTheme}
        </Script>
        <AppConfigProvider appName={appName}>
          <ColorThemeSync />
          <ServiceWorkerRegister />
          {children}
        </AppConfigProvider>
      </body>
    </html>
  );
}
