/**
 * Image Proxy API
 * Proxies trusted storage URLs only.
 * This avoids exposing an open SSRF relay while still supporting
 * self-hosted storage origins that may not be directly reachable by browsers.
 */

import { NextRequest, NextResponse } from 'next/server';
import { isTrustedStorageImageUrl } from '@/lib/shared/image-security';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const imageUrl = searchParams.get('url');

    if (!imageUrl) {
      return NextResponse.json(
        { error: 'Missing image URL parameter' },
        { status: 400 }
      );
    }

    if (!isTrustedStorageImageUrl(imageUrl)) {
      return NextResponse.json(
        { error: 'Image URL is not allowed' },
        { status: 403 }
      );
    }

    const imageResponse = await fetch(imageUrl, {
      headers: {
        'Accept': 'image/*',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: 'no-store',
    });

    if (imageResponse.status >= 300 && imageResponse.status < 400) {
      return NextResponse.json(
        { error: 'Redirected image responses are not allowed' },
        { status: 400 }
      );
    }

    if (!imageResponse.ok) {
      console.error('Failed to fetch trusted image:', {
        status: imageResponse.status,
        statusText: imageResponse.statusText
      });
      
      return NextResponse.json(
        { error: 'Failed to fetch image' },
        { status: imageResponse.status }
      );
    }

    const contentType = imageResponse.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      return NextResponse.json(
        { error: 'Only image responses are allowed' },
        { status: 415 }
      );
    }

    const contentLength = Number(imageResponse.headers.get('content-length') || 0);
    if (contentLength > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'Image is too large to proxy' },
        { status: 413 }
      );
    }

    const imageBuffer = await imageResponse.arrayBuffer();
    if (imageBuffer.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'Image is too large to proxy' },
        { status: 413 }
      );
    }

    return new NextResponse(imageBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=300, stale-while-revalidate=60',
        'X-Content-Type-Options': 'nosniff',
      },
    });

  } catch (error) {
    console.error('Error proxying image:', error);
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      return NextResponse.json(
        { error: 'Timed out while fetching image' },
        { status: 504 }
      );
    }

    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// Handle OPTIONS for CORS preflight
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 405,
  });
}

