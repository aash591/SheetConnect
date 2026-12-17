import type { MetadataRoute } from 'next';
import { getAppDescription, getAppName } from '@/lib/app-config';

export const dynamic = 'force-dynamic';

export default function manifest(): MetadataRoute.Manifest {
  const appName = getAppName();

  return {
    name: appName,
    short_name: appName,
    description: getAppDescription(appName),
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    theme_color: '#146b41',
    background_color: '#f6f8f7',
    icons: [
      {
        src: '/android-chrome-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/android-chrome-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/apple-touch-icon.png',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  };
}
